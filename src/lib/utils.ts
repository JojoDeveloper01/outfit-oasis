import { sanitizeName } from "./functions";
import { mkdir, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { uploadDir, type UploadFolder } from "./uploads";
import sharp from "sharp";

import { google } from "googleapis";
import nodemailer from "nodemailer";
import config from "./config";

export async function saveFileToPublic(file: File, name: string, type: string): Promise<string> {
  const folder: UploadFolder = type === "profile" ? "profile_users" : "items_images";
  const dir = uploadDir(folder);
  await mkdir(dir, { recursive: true });

  // Random suffix: uploads never collide with each other or with bundled images.
  const fileName = `${type}_${sanitizeName(name) || "image"}-${randomBytes(4).toString("hex")}.avif`;

  // Always re-encode, so only real images are ever stored.
  await sharp(Buffer.from(await file.arrayBuffer()))
    .avif({ quality: 80 })
    .toFile(path.join(dir, fileName));

  return `/${folder}/${fileName}`;
}

// Delete uploaded images only. Bundled images and the default avatar are never removed.
export async function deleteImage(imagePath: string): Promise<void> {
  const match = /^\/(items_images|profile_users)\/([a-z0-9_-]+\.avif)$/.exec(imagePath);
  if (!match) return;
  try {
    await unlink(path.join(uploadDir(match[1] as UploadFolder), match[2]));
  } catch (error: any) {
    if (error.code !== "ENOENT") console.error("Error deleting the image:", error);
  }
}

//Send Email

let oAuth2Client: any = null;
let transporter: any = null;

const getOAuth2Client = () => {
  if (!oAuth2Client) {
    oAuth2Client = new google.auth.OAuth2(
      config.CLIENT_ID,
      config.CLIENT_SECRET,
      config.REDIRECT_URI
    );
    oAuth2Client.setCredentials({ refresh_token: config.REFRESH_TOKEN });
  }

  return oAuth2Client;
};

const getTransporter = async () => {
  if (!transporter) {
    const accessToken = await getOAuth2Client().getAccessToken();

    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        type: "OAuth2",
        user: config.EMAIL,
        clientId: config.CLIENT_ID,
        clientSecret: config.CLIENT_SECRET,
        refreshToken: config.REFRESH_TOKEN,
        accessToken: accessToken,
      },
    } as nodemailer.TransportOptions);
  }

  return transporter;
};

// Email is optional: without Google credentials the site keeps working and only logs a warning.
export const sendEmail = async (to: any, message: any) => {
  if (!config.CLIENT_ID || !config.CLIENT_SECRET || !config.REFRESH_TOKEN || !config.EMAIL) {
    console.warn("Email not sent: Google mail credentials are not configured.");
    return null;
  }
  try {
    const transport = await getTransporter();
    return await transport.sendMail({
      from: `"Outfit Oasis" <${config.EMAIL}>`,
      to: to,
      subject: message.subject,
      html: message.html,
    });
  } catch (error) {
    transporter = null;
    console.error("Erro ao enviar email:", error instanceof Error ? error.message : error);
    return null;
  }
};

//
interface DashboardItem {
  href: string;
  label: string;
}

export const dashboardItems = (lang: string, t: (key: string) => string): DashboardItem[] => [
  {
    href: `/${lang}/dashboard/analytics`,
    label: t("nav.analytics"),
  },
  {
    href: `/${lang}/dashboard/users`,
    label: t("nav.users"),
  },
  {
    href: `/${lang}/dashboard/items`,
    label: t("nav.items"),
  },
];