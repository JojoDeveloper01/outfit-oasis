import { getSecret } from "astro:env/server";
import { createClient } from "@libsql/client";

// DATABASE_URL is a local file on the server (file:/data/outfit.db). Remote libsql URLs still work.
export const turso = createClient({
    url: getSecret("DATABASE_URL") || getSecret("TURSO_DATABASE_URL") || "file:./data/outfit.db",
    authToken: getSecret("TURSO_AUTH_TOKEN"),
});
