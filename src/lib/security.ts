// Pure security helpers (no Astro imports) so they can be tested and reused by scripts.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const DAY_MS = 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64);
    return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: unknown): boolean {
    const [scheme, salt, hash] = String(stored ?? "").split("$");
    if (scheme !== "scrypt" || !salt || !hash) return false;
    const expected = Buffer.from(hash, "base64");
    if (expected.length !== 64) return false;
    return timingSafeEqual(scryptSync(password, Buffer.from(salt, "base64"), 64), expected);
}

// The password hash is part of the signature: changing a password ends old sessions.
function sign(payload: string, passwordHash: string, secret: string): string {
    return createHmac("sha256", secret).update(`${payload}.${passwordHash}`).digest("base64url");
}

export function createSessionToken(userId: number, passwordHash: string, secret: string, ttlSeconds: number, now = Date.now()): string {
    const payload = `${userId}.${Math.floor(now / 1000) + ttlSeconds}`;
    return `${payload}.${sign(payload, passwordHash, secret)}`;
}

export function sessionUserId(token: string | undefined, now = Date.now()): number | null {
    const match = /^(\d{1,12})\.(\d{1,12})\.[A-Za-z0-9_-]{43}$/.exec(token ?? "");
    if (!match || Number(match[2]) * 1000 <= now) return null;
    return Number(match[1]);
}

export function verifySessionToken(token: string, passwordHash: string, secret: string, now = Date.now()): boolean {
    if (sessionUserId(token, now) === null) return false;
    const [id, expires, signature] = token.split(".");
    const expected = sign(`${id}.${expires}`, passwordHash, secret);
    return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

// Same pricing rule as the calendar: same day costs 80% of one day.
export function rentalQuote(pricePerDay: number, startDate: string, endDate: string, now = new Date()): { days: number; cents: number } {
    const parse = (value: string) => {
        const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
        if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error("Invalid date");
        return time;
    };
    const start = parse(startDate);
    const end = parse(endDate);
    const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
    if (start < today || end < start || end > today + 366 * DAY_MS) throw new Error("Invalid rental period");
    if (!(pricePerDay > 0)) throw new Error("Invalid price");
    const days = Math.round((end - start) / DAY_MS);
    return { days, cents: Math.round(pricePerDay * (days === 0 ? 0.8 : days) * 100) };
}

export function createRateLimiter(max: number, windowMs: number) {
    const hits = new Map<string, { count: number; reset: number }>();
    return (key: string, now = Date.now()): boolean => {
        if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
        const entry = hits.get(key);
        if (!entry || entry.reset <= now) {
            hits.set(key, { count: 1, reset: now + windowMs });
            return true;
        }
        entry.count += 1;
        return entry.count <= max;
    };
}
