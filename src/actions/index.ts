import { defineAction, ActionError } from "astro:actions";
import { z } from "astro:schema";
import { getSecret } from "astro:env/server";
import type { ActionAPIContext } from "astro:actions";
import { saveFileToPublic, deleteImage, sendEmail } from "@lib/utils";
import {
    addUser, editUser, deleteUser, getUserByEmail,
    getUserColById, addItem, getItemByName, editItem,
    getItemByID, deleteItem, thereIsReservation, addUReservation, editRentalStatus, getRentalDateWithItemID,
    paymentExists,
} from "@lib/dbFunctions";
import { getSessionUser, startSession, endSession } from "@lib/auth";
import { createRateLimiter, hashPassword, rentalQuote, verifyPassword } from "@lib/security";

import Stripe from "stripe";

// Payments stay disabled until STRIPE_SECRET_KEY is set on the server.
function getStripeClient() {
    const key = getSecret("STRIPE_SECRET_KEY");
    if (!key) {
        throw new ActionError({ code: "FORBIDDEN", message: "Online payments are not available yet." });
    }
    return new Stripe(key);
}

const loginLimit = createRateLimiter(10, 15 * 60 * 1000);
const signupLimit = createRateLimiter(10, 60 * 60 * 1000);

function clientKey(context: ActionAPIContext) {
    return context.request.headers.get("cf-connecting-ip") || "local";
}

function tooMany() {
    return new ActionError({ code: "TOO_MANY_REQUESTS", message: "Too many attempts. Please try again later." });
}

async function requireUser(context: ActionAPIContext) {
    const user = await getSessionUser(context.cookies);
    if (!user) throw new ActionError({ code: "UNAUTHORIZED", message: "Please log in." });
    return user;
}

async function requireStaff(context: ActionAPIContext) {
    const user = await requireUser(context);
    if (user.user_type !== "staff") throw new ActionError({ code: "FORBIDDEN", message: "Staff only." });
    return user;
}

async function requireSelfOrStaff(context: ActionAPIContext, id: number) {
    const user = await requireUser(context);
    if (user.id !== id && user.user_type !== "staff") {
        throw new ActionError({ code: "FORBIDDEN", message: "Not allowed." });
    }
    return user;
}

//User Schemas
const baseUserSchema = z.object({
    name: z
        .string()
        .min(3, "Name must be at least 3 characters")
        .max(20, "Your name must be no more than 20 characters"),
    email: z
        .string()
        .trim()
        .toLowerCase()
        .email("Invalid email format"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    user_type: z.enum(["client", "staff"]),
    phone: z
        .string()
        .regex(/^\d+$/, "Phone number must contain only digits")
        .min(9, "Phone number must be at least 9 digits")
        .optional(),
    profile_pic: z
        .any()
        .refine((file) => !file || !file.size || file.size <= 2 * 1024 * 1024, "File must be less than 2MB")
        .optional()
});

const addUserSchema = baseUserSchema;

const editUserSchema = baseUserSchema
    .partial() // Torna todos os campos opcionais
    .extend({
        id: z.string().min(1, "User ID is required."), // ID obrigatório
    });

//Item Schemas
const baseItemSchema = z.object({
    name: z
        .string()
        .min(3, "Name must be at least 3 characters")
        .max(80, "Your item name must be no more than 80 characters"),
    category: z
        .string()
        .min(2, "category must be at least 2 characters")
        .max(20, "Your item category must be no more than 20 characters"),
    type: z.enum(["clothing", "footwear", "other"]),
    size: z.enum(["XS", "S", "M", "L", "XL", "XXL"]),
    color: z.enum(["red", "blue", "yellow", "green", "brown", "black", "white", "other"]),
    brand: z
        .string()
        .min(2, "Brand must be at least 2 characters")
        .max(15, "Your item name must be no more than 15 characters"),
    condition: z.enum(["new", "used", "worn"]),
    rental_price: z
        .string()
        .nonempty("Rental price is required.")
        .regex(/^\d+(\.\d{1,2})?$/, "Rental price must be a valid number with up to 2 decimal places.")
        .transform((value) => parseFloat(value))
        .refine((value) => value >= 0.01, "Rental price must be greater than 0"),
    image: z
        .instanceof(File)
        .refine(file => file.size > 0, "Image is required.")
        .refine((file) => file && file.size <= 2 * 1024 * 1024, "File must be less than 2MB"),
});
const addItemSchema = baseItemSchema;
const editItemSchema = baseItemSchema
    .partial() // Torna todos os campos opcionais
    .extend({
        id: z.string().min(1, "Item ID is required."), // ID obrigatório
    });

export const server = {

    login: defineAction({
        // 1) Validação Zod já acontece automaticamente por `input:` 
        input: z.object({
            email: z.string().trim().toLowerCase().email("Invalid email format"),
            password: z.string().min(8, "Password must be at least 8 characters"),
        }),
        handler: async ({ email, password }, context) => {
            if (!loginLimit(`${clientKey(context)}:${email}`)) throw tooMany();

            const found = await getUserByEmail(email);
            if (!found || !verifyPassword(password, found.password)) {
                return { valid: false, message: "Wrong email or password" };
            }

            await startSession(context.cookies, Number(found.id));
            const { password: _password, ...user } = { ...found };
            return { valid: true, user };
        },
    }),

    logout: defineAction({
        handler: async (_input, context) => {
            endSession(context.cookies);
            return { valid: true };
        },
    }),

    //User Actions
    addUser: defineAction({
        accept: "form",
        input: addUserSchema,
        handler: async (input, context) => {
            const session = await getSessionUser(context.cookies);
            const isStaff = session?.user_type === "staff";
            if (!isStaff && !signupLimit(clientKey(context))) throw tooMany();

            //console.log("input: ", input)

            try {
                // Verify if user already exist
                const existingUser = await getUserByEmail(input.email);
                //console.log("existingUser: ", existingUser)

                if (existingUser) {
                    throw new ActionError({
                        code: "CONFLICT",
                        message: "A user with this email already exists",
                    });
                }

                const getProfilePicPath = async () => {
                    if (input.profile_pic && input.profile_pic.size > 0) {
                        // Salva a imagem e retorna o caminho
                        return await saveFileToPublic(input.profile_pic, input.name, "profile");
                    } else {
                        // Caminho padrão
                        return "/profile_users/default.webp";
                    }
                };

                const profilePicPath = await getProfilePicPath()

                const user = await addUser({
                    name: input.name,
                    email: input.email,
                    password: hashPassword(input.password),
                    // Only staff can create staff accounts.
                    user_type: isStaff ? input.user_type : "client",
                    phone: input.phone ? Number(input.phone) : null,
                    profile_pic: profilePicPath,
                });

                // A staff member creating an account keeps their own session.
                if (!session) await startSession(context.cookies, Number(user.id));

                return { valid: true, user: { ...user } }
            } catch (error) {
                if (error instanceof Error) {
                    throw error; // Lança erro caso seja outro tipo de erro
                } else {
                    throw new Error("Unknown error occurred");
                }
            }
        },
    }),

    validateUserField: defineAction({
        input: z.object({
            value: z.any().optional(),
            field: z.enum(["name", "email", "user_type", "phone", "password"]),
        }),
        handler: async ({ field, value }) => {
            try {

                //console.log("field, value: ", field, value)

                // Valida o valor com base no campo específico
                const validationSchemas: Record<string, z.ZodSchema> = {
                    name: baseUserSchema.shape.name,
                    email: baseUserSchema.shape.email,
                    user_type: baseUserSchema.shape.user_type,
                    phone: baseUserSchema.shape.phone,
                    password: baseUserSchema.shape.password,
                };

                if (!validationSchemas[field]) {
                    throw new ActionError({
                        code: "BAD_REQUEST",
                        message: `Field "${field}" is not supported for validation.`,
                    });
                }

                // Executa a validação
                validationSchemas[field].parse(value);

                return { valid: true };
            } catch (error) {
                if (error instanceof z.ZodError) {
                    return {
                        valid: false,
                        message: error.errors[0].message,
                    };
                }
                throw error;
            }
        },
    }),

    addProfilePic: defineAction({
        accept: "form",
        input: z.object({
            id: z.number().min(1, "User ID is required."),
            profile_pic: z
                .instanceof(File)
                .refine((file) => file.size > 0, "An image file is required.")
                .refine((file) => file.size <= 2 * 1024 * 1024, "The file size must be less than 2MB."),

        }),
        handler: async ({ id, profile_pic }, context) => {
            await requireSelfOrStaff(context, id);
            try {
                //console.log("profile_pic: ", profile_pic)

                const name = await getUserColById("name", Number(id));

                const getImagePath = async () => {
                    try {
                        return await saveFileToPublic(profile_pic, String(name), "profile");
                    } catch (error) {
                        console.error("Error saving image to public path:", error);
                        throw new ActionError({
                            code: "INTERNAL_SERVER_ERROR",
                            message: "Failed to save profile picture.",
                        });
                    }
                };

                const imagePath = await getImagePath();

                // Atualiza o caminho da imagem no banco de dados
                await editUser(id, { profile_pic: imagePath });
            } catch (error) {
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: "Failed to save profile picture.",
                });
            }
        },
    }),

    editUser: defineAction({
        input: editUserSchema.omit({ profile_pic: true }),
        handler: async (input, context) => {
            const id = Number(input.id);
            const session = await requireSelfOrStaff(context, id);
            if (input.user_type && session.user_type !== "staff") {
                throw new ActionError({ code: "FORBIDDEN", message: "Staff only." });
            }

            const updates: Record<string, any> = {};
            if (input.name) updates.name = input.name;
            if (input.user_type) updates.user_type = input.user_type;
            if (input.phone) updates.phone = Number(input.phone);
            if (input.password) updates.password = hashPassword(input.password);

            // Verifica email duplicado
            if (input.email) {
                const existingUser = await getUserByEmail(input.email);
                if (existingUser && existingUser.id !== id) {
                    throw new ActionError({
                        code: "CONFLICT",
                        message: "A user with this email already exists.",
                    });
                }
                updates.email = input.email;
            }

            if (!(await editUser(id, updates))) {
                throw new ActionError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to edit user." });
            }
            // Changing the password ends old sessions: renew the current one.
            if (updates.password && session.id === id) await startSession(context.cookies, id);
        },
    }),

    //Item Actions
    addItem: defineAction({
        accept: "form",
        input: addItemSchema,
        handler: async (input, context) => {
            await requireStaff(context);

            let errorMessage = "Failed to add item. Please try again."
            let codeError: any = "INTERNAL_SERVER_ERROR"

            try {
                const existingItem = await getItemByName(input.name);

                if (existingItem) {
                    errorMessage = "A item with this name already exists"
                    codeError = "CONFLICT"
                    throw new Error(errorMessage);
                }

                const getImagePath = async () => {
                    if (input.image && input.image.size > 0) {
                        // Salva a imagem e retorna o caminho
                        return await saveFileToPublic(input.image, input.name, "item");
                    }
                    else {
                        throw new ActionError({
                            code: codeError,
                            message: errorMessage,
                        });
                    }
                };

                const imagePath = await getImagePath()

                await addItem({
                    name: input.name,
                    type: input.type,
                    category: input.category,
                    size: input.size,
                    color: input.color,
                    brand: input.brand,
                    rental_price: input.rental_price.toString(),
                    condition: input.condition,
                    image: imagePath,
                });
            } catch (error: any) {
                //console.error("Error adding item:", error.message);
                throw new ActionError({
                    code: codeError,
                    message: errorMessage,
                });
            }
        },
    }),

    validateItemField: defineAction({
        input: z.object({
            field: z.enum(["name", "category", "type", "color", "size", "brand", "condition", "rental_price"]),
            value: z.string().optional(),
            id: z.string().min(1, "Item ID is required."),
        }),
        handler: async ({ field, value, id }, context) => {
            await requireStaff(context);
            try {
                // Valida o valor com base no campo específico
                const validationSchemas: Record<string, z.ZodSchema> = {
                    name: baseItemSchema.shape.name,
                    category: baseItemSchema.shape.category,
                    type: baseItemSchema.shape.type,
                    color: baseItemSchema.shape.color,
                    size: baseItemSchema.shape.size,
                    brand: baseItemSchema.shape.brand,
                    condition: baseItemSchema.shape.condition,
                    rental_price: baseItemSchema.shape.rental_price,
                };

                if (!validationSchemas[field]) {
                    throw new ActionError({
                        code: "BAD_REQUEST",
                        message: `Field "${field}" is not supported for validation.`,
                    });
                }

                // Executa a validação
                validationSchemas[field].parse(value);

                return { valid: true };
            } catch (error) {
                if (error instanceof z.ZodError) {
                    return {
                        valid: false,
                        message: error.errors[0].message,
                    };
                }
                throw error;
            }
        },
    }),

    editItem: defineAction({
        input: editItemSchema.omit({ image: true }),
        handler: async (input, context) => {
            await requireStaff(context);
            try {
                const updates: Record<string, any> = {};
                if (input.name) updates.name = input.name;
                if (input.category) updates.category = input.category;
                if (input.type) updates.type = input.type;
                if (input.color) updates.color = input.color;
                if (input.size) updates.size = input.size;
                if (input.brand) updates.brand = input.brand;
                if (input.condition) updates.condition = input.condition;
                if (input.rental_price) updates.rental_price = input.rental_price;

                // Verifica name duplicado
                if (input.name) {
                    const existingItem = await getItemByName(input.name);
                    if (existingItem && existingItem.id !== Number(input.id)) {
                        throw new ActionError({
                            code: "CONFLICT",
                            message: "Item with this name already exists.",
                        });
                    }
                    updates.name = input.name;
                }

                await editItem(Number(input.id), updates);
            } catch (error) {
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: "Failed to edit item. Please try again.",
                });
            }
        },
    }),

    getItemID: defineAction({
        input: z.object({
            id: z.number().min(1, "Item id is required."),
        }),
        handler: async ({ id }) => {
            try {
                const item = await getItemByID(id);

                if (!item) {
                    throw new ActionError({
                        code: "NOT_FOUND",
                        message: "Item not found.",
                    });
                }

                return item;
            } catch (error) {
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: "Failed to get item ID. Please try again.",
                });
            }
        },
    }),

    //Delete User or Item

    delete: defineAction({
        input: z.object({
            id: z.number().min(1, "ID is required."),
            type: z.enum(["user", "item"]),
        }),
        handler: async (input, context) => {
            if (input.type === "user") await requireSelfOrStaff(context, input.id);
            else await requireStaff(context);

            try {
                // The image path comes from the database, never from the client.
                if (input.type === "user") {
                    const image = await getUserColById("profile_pic", input.id);
                    await deleteUser(input.id);
                    if (image) await deleteImage(String(image));
                } else {
                    // Items are only hidden, so their images stay for the rental history.
                    await deleteItem(input.id);
                }
            } catch (error: any) {
                console.error(`Error deleting ${input.type}:`, error);
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: `Failed to delete ${input.type}.`,
                });
            }
        },
    }),

    //Stripe
    createPaymentIntent: defineAction({
        input: z.object({
            item_id: z.number().min(1),
            start_date: z.string(),
            end_date: z.string(),
        }),
        handler: async ({ item_id, start_date, end_date }, context) => {
            const user = await requireUser(context);
            const stripe = getStripeClient();
            const item = await getItemByID(item_id);
            if (!item) throw new ActionError({ code: "NOT_FOUND", message: "Item not found." });
            if (await thereIsReservation(item_id, start_date, end_date)) {
                throw new ActionError({ code: "CONFLICT", message: "This item is already booked for those days." });
            }

            try {
                const { cents } = rentalQuote(Number(item.rental_price), start_date, end_date);
                const paymentIntent = await stripe.paymentIntents.create({
                    amount: cents,
                    currency: "eur",
                    automatic_payment_methods: { enabled: true },
                    metadata: { user_id: String(user.id), item_id: String(item_id), start_date, end_date },
                });

                return { clientSecret: paymentIntent.client_secret };
            } catch (error: any) {
                console.error("Error Creating PaymentIntent:", error.message);
                throw new ActionError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to start the payment." });
            }
        },
    }),

    thereIsReservation: defineAction({
        input: z.object({
            user_id: z.number().min(1, "user id is required."),
            item_id: z.number().min(1, "item id is required."),
            start_date: z.string().refine(
                (date) => !isNaN(Date.parse(date)), // Verifica se a string pode ser convertida para uma data válida
                { message: "start_date must be a valid date in YYYY-MM-DD format." }
            ),
            end_date: z.string().refine(
                (date) => !isNaN(Date.parse(date)), // Verifica se a string pode ser convertida para uma data válida
                { message: "end_date must be a valid date in YYYY-MM-DD format." }
            ),
        }),
        handler: async ({ item_id, start_date, end_date }) => {
            try {
                const reservation = Boolean(await thereIsReservation(item_id, start_date, end_date));
                //console.log("reservation: ", reservation)

                return reservation;
            } catch (error) {
                console.error("Error in sendEmail:", error);
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: (error instanceof Error ? error.message : "Unknown error") || "Failed to send email. Please try again.",
                });
            }
        },
    }),

    itemPaymentConfirmation: defineAction({
        input: z.object({
            payment_intent_id: z.string().regex(/^pi_[A-Za-z0-9]+$/),
        }),
        handler: async ({ payment_intent_id }, context) => {
            const user = await requireUser(context);
            const stripe = getStripeClient();
            try {
                const intent = await stripe.paymentIntents.retrieve(payment_intent_id);
                if (intent.status !== "succeeded" || intent.metadata.user_id !== String(user.id)) {
                    throw new ActionError({ code: "FORBIDDEN", message: "Payment not confirmed." });
                }
                if (await paymentExists(intent.id)) return { success: true };

                const item_id = Number(intent.metadata.item_id);
                const { start_date, end_date } = intent.metadata;
                const payment_amount = intent.amount / 100;

                const item = await getItemByID(item_id);
                if (!item) throw new ActionError({ code: "NOT_FOUND", message: "Item not found." });
                if (await thereIsReservation(item_id, start_date, end_date)) {
                    throw new ActionError({ code: "CONFLICT", message: "This item is already booked. Contact us for a refund." });
                }

                await addUReservation(user.id, item_id, start_date, end_date, payment_amount, "card", intent.id);
                const email = user.email;

                //messagem para enviar ao user
                const message = {
                    subject: "Thank You for Your Purchase at Oafit Oasis! 🛍️",
                    html: `
                      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
                        <h2 style="color: #5A9;">Thank You for Your Order!</h2>
                        <p>
                          Hi there, <br><br>
                          We’re excited to let you know that your purchase has been successfully processed! Thank you for shopping at <strong>Oafit Oasis</strong>.
                        </p>
                        <p>
                          Your order is ready to collect at address <a href="https://maps.app.goo.gl/EhatjmBKQSNDYaQD6">Rua José Nogueira Vaz 16, Póvoa de Santa Iria</a>.
                        </p>
                        <div style="background-color: #f9f9f9; padding: 15px; border-radius: 5px; margin: 20px 0;">
                          <p><strong>Order Summary:</strong></p>
                          <ul style="list-style: none; padding: 0; margin: 0;">
                            <li>🎽 Product: <strong>${item.name}</strong></li>
                            <li>💲 Price per day: <strong>${item.rental_price}</strong></li>
                            <li>💵 Total: <strong>${payment_amount} €</strong></li>
                          </ul>
                        </div>
                        <p>
                          If you have any questions about your order, feel free to reply to this email, and our support team will be happy to assist you.
                        </p>
                        <p>
                          Warm regards, <br>
                          <strong>The Oafit Oasis Team</strong>
                        </p>
                        <footer style="font-size: 12px; color: #777; margin-top: 20px;">
                          <p>
                            <em>This is an automated email. Please do not reply to this message.</em>
                          </p>
                        </footer>
                      </div>
                    `,
                };

                //console.log("message: ", message)

                // Envia o email (opcional: a reserva já está registada)
                await sendEmail(email, message);

                return { success: true };
            } catch (error) {
                console.error("Error in confirmation in reservation:", error);
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: (error instanceof Error ? error.message : "Unknown error") || "Failed to confirm reservation. Please try again.",
                });
            }
        },
    }),

    //Rent
    getRentalDate: defineAction({
        input: z.object({
            id: z.number().min(1, "Item ID is required."),
        }),
        handler: async ({ id }) => {
            const rentalDate = await getRentalDateWithItemID(id);
            if (!rentalDate) {
                throw new ActionError({
                    code: "NOT_FOUND",
                    message: "Item not found.",
                });
            }
            return { rentalDate };
        },
    }),

    validateRentField: defineAction({
        input: z.object({
            value: z.enum(["active", "completed", "late"]),
            id: z.number().min(1, "Rental ID is required."),
        }),
        handler: async ({ value, id }, context) => {
            await requireStaff(context);
            try {
                return { valid: true };
            } catch (error) {
                if (error instanceof z.ZodError) {
                    return {
                        valid: false,
                        message: error.message,
                    };
                }
                throw error;
            }
        },
    }),

    editRent: defineAction({
        input: z.object({
            id: z.number().min(1, "Rental ID is required."),
            value: z.enum(['active', 'completed', 'late']),
        }),
        handler: async ({ id, value }, context) => {
            await requireStaff(context);
            try {
                await editRentalStatus(id, value);
            } catch (error) {
                throw new ActionError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: "Failed to edit rental rental. Please try again.",
                });
            }
        },
    }),
};