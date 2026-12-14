import { getSecret } from "astro:env/server";
import type { AstroCookies } from "astro";
import { getUserAuthByID } from "./dbFunctions";
import { createSessionToken, sessionUserId, verifySessionToken } from "./security";

const SESSION_COOKIE = "session";
const HINT_COOKIE = "id"; // read by client scripts for UI only, never trusted by the server
const TTL_SECONDS = 60 * 60 * 8;

export interface SessionUser {
    id: number;
    name: string;
    email: string;
    user_type: "client" | "staff";
    phone: number | null;
    profile_pic: string;
}

function secret(): string {
    const value = getSecret("SESSION_SECRET");
    if (!value || value.length < 32) throw new Error("SESSION_SECRET must have at least 32 characters");
    return value;
}

function cookieOptions() {
    return {
        path: "/",
        sameSite: "lax" as const,
        secure: getSecret("COOKIE_SECURE") !== "false",
        maxAge: TTL_SECONDS,
    };
}

export async function getSessionUser(cookies: AstroCookies): Promise<SessionUser | undefined> {
    const token = cookies.get(SESSION_COOKIE)?.value;
    const id = sessionUserId(token);
    if (!token || id === null) return undefined;
    const row = await getUserAuthByID(id);
    if (!row || !verifySessionToken(token, String(row.password), secret())) return undefined;
    const { password: _password, ...user } = row;
    return user as unknown as SessionUser;
}

export async function startSession(cookies: AstroCookies, userId: number) {
    const row = await getUserAuthByID(userId);
    if (!row) throw new Error("User not found");
    const token = createSessionToken(userId, String(row.password), secret(), TTL_SECONDS);
    cookies.set(SESSION_COOKIE, token, { ...cookieOptions(), httpOnly: true });
    cookies.set(HINT_COOKIE, String(userId), cookieOptions());
}

export function endSession(cookies: AstroCookies) {
    cookies.delete(SESSION_COOKIE, { path: "/" });
    cookies.delete(HINT_COOKIE, { path: "/" });
}
