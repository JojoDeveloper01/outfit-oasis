import { getSecret } from "astro:env/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

export type UploadFolder = "items_images" | "profile_users";

export function uploadDir(folder: UploadFolder): string {
    return path.join(getSecret("DATA_DIR") || path.join(process.cwd(), "data"), "uploads", folder);
}

// Uploaded files live in the data volume; bundled images are still served statically.
export async function serveUpload(folder: UploadFolder, name: string | undefined): Promise<Response> {
    if (!name || !/^[a-z0-9_-]+\.avif$/.test(name)) return new Response("Not found", { status: 404 });
    try {
        const data = await readFile(path.join(uploadDir(folder), name));
        return new Response(new Uint8Array(data), {
            headers: { "Content-Type": "image/avif", "Cache-Control": "public, max-age=3600" },
        });
    } catch {
        return new Response("Not found", { status: 404 });
    }
}
