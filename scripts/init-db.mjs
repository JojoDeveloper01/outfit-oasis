// Creates the schema, the demo catalogue and the optional first staff account. Safe to run on every start.
import { createClient } from "@libsql/client";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { hashPassword } from "../src/lib/security.ts";

const url = process.env.DATABASE_URL || "file:./data/outfit.db";
if (url.startsWith("file:")) mkdirSync(path.dirname(url.slice("file:".length)), { recursive: true });
const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

await db.executeMultiple(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));

// Clearly fake demo data: invented brand, names and prices.
const demo = [
    ["Demo Pink Blazer", "Blazer", "M", "red", 18, "casaco-de-ajuste-descontra-do-com-fecho-trespassado"],
    ["Demo Beige Jacket", "Blazer", "S", "brown", 16, "casaco-em-mistura-de-algod-o-com-costas-abertas-e-forro-de-seda"],
    ["Demo Cream Three-Piece Suit", "Suit", "L", "white", 35, "fato-de-ajuste-slim-de-tr-s-pe-as-em-tecido-com-micropadr-o"],
    ["Demo Charcoal Three-Piece Suit", "Suit", "L", "black", 32, "fato-de-tr-s-pe-as-ajuste-slim-em-l"],
    ["Demo Brown Coat", "Coat", "M", "brown", 22, "ofanto"],
    ["Demo White Dress", "Dress", "S", "white", 25, "vestido-branco-ariana-grande"],
];

const articles = await db.execute("SELECT COUNT(*) AS total FROM articles");
if (process.env.SEED_DEMO !== "false" && Number(articles.rows[0].total) === 0) {
    await db.batch(
        demo.map(([name, category, size, color, price, image]) => ({
            sql: "INSERT INTO articles (name, type, category, size, color, brand, rental_price, condition, image) VALUES (?, 'clothing', ?, ?, ?, 'DemoBrand', ?, 'used', ?)",
            args: [name, category, size, color, price, `/items_images/item_${image}.avif`],
        })),
        "write",
    );
    console.log(`Seeded ${demo.length} demo items.`);
}

const { STAFF_EMAIL, STAFF_PASSWORD } = process.env;
if (STAFF_EMAIL && STAFF_PASSWORD) {
    if (STAFF_PASSWORD.length < 12) throw new Error("STAFF_PASSWORD must have at least 12 characters");
    const result = await db.execute({
        sql: "INSERT OR IGNORE INTO users (name, email, password, user_type) VALUES ('Staff', ?, ?, 'staff')",
        args: [STAFF_EMAIL.toLowerCase(), hashPassword(STAFF_PASSWORD)],
    });
    if (result.rowsAffected) console.log("Created the staff account.");
}
db.close();
