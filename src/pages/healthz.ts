import type { APIRoute } from "astro";
import { getSecret } from "astro:env/server";
import { turso } from "@turso";

export const GET: APIRoute = async () => {
    const version = getSecret("APP_VERSION") || "unknown";
    const env = getSecret("SITE_ENV") || "unknown";
    try {
        const result = await turso.execute("SELECT COUNT(*) AS total FROM articles");
        return Response.json({ status: "ok", env, version, articles: Number(result.rows[0].total) });
    } catch (error) {
        console.error("Health check failed:", error);
        return Response.json({ status: "error", env, version }, { status: 500 });
    }
};
