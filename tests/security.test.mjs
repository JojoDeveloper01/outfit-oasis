import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import {
    createRateLimiter, createSessionToken, hashPassword, rentalQuote,
    sessionUserId, verifyPassword, verifySessionToken,
} from "../src/lib/security.ts";

const secret = "s".repeat(32);

test("passwords are hashed and plaintext values never match", () => {
    const hash = hashPassword("correct horse battery");
    assert.ok(verifyPassword("correct horse battery", hash));
    assert.ok(!verifyPassword("wrong", hash));
    assert.ok(!verifyPassword("1234", "1234"));
});

test("sessions cannot be forged, expire and end on password change", () => {
    const token = createSessionToken(7, "hash-a", secret, 60);
    assert.equal(sessionUserId(token), 7);
    assert.ok(verifySessionToken(token, "hash-a", secret));
    assert.ok(!verifySessionToken(token.replace(/^7/, "1"), "hash-a", secret));
    assert.ok(!verifySessionToken(token, "hash-b", secret));
    assert.ok(!verifySessionToken(token, "hash-a", "x".repeat(32)));
    assert.equal(sessionUserId(token, Date.now() + 61_000), null);
    assert.equal(sessionUserId("1"), null);
});

test("rental price is computed from the dates", () => {
    const now = new Date("2026-01-10T12:00:00Z");
    assert.equal(rentalQuote(10, "2026-01-11", "2026-01-11", now).cents, 800);
    assert.equal(rentalQuote(10, "2026-01-11", "2026-01-14", now).cents, 3000);
    assert.throws(() => rentalQuote(10, "2026-01-09", "2026-01-11", now));
    assert.throws(() => rentalQuote(10, "2026-01-12", "2026-01-11", now));
    assert.throws(() => rentalQuote(10, "2026-02-31", "2026-03-05", now));
});

test("rate limiter blocks after the maximum and resets", () => {
    const limit = createRateLimiter(2, 1000);
    assert.deepEqual([limit("a", 0), limit("a", 1), limit("a", 2), limit("a", 1001)], [true, true, false, true]);
});

test("init-db applies to an empty database and is idempotent", async () => {
    const url = `file:${path.join(mkdtempSync(path.join(tmpdir(), "outfit-")), "db.sqlite")}`;
    const env = { ...process.env, DATABASE_URL: url, STAFF_EMAIL: "staff@example.test", STAFF_PASSWORD: "p".repeat(16) };
    const run = () => execFileSync(process.execPath, ["scripts/init-db.mjs"], { env });
    run();
    run();
    const db = createClient({ url });
    const count = async (table) => Number((await db.execute(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n);
    assert.equal(await count("articles"), 6);
    assert.equal(await count("users"), 1);
    for (const table of ["reservations", "rentals", "payments"]) assert.equal(await count(table), 0);
    db.close();
});
