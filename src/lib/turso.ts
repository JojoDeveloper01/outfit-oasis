import { getSecret } from "astro:env/server";
import { createClient } from "@libsql/client/web";

export const turso = createClient({
    url: getSecret("TURSO_DATABASE_URL")!,
    authToken: getSecret("TURSO_AUTH_TOKEN"),
});
