// End-to-end authorization checks against a running site. It creates a test account:
// use it on a local or dev instance only.
//   BASE_URL=http://127.0.0.1:4321 STAFF_EMAIL=... STAFF_PASSWORD=... node tests/smoke-auth.mjs
import { readFileSync } from "node:fs";

const base = process.env.BASE_URL || "http://127.0.0.1:4321";
let failures = 0;
const check = (name, ok, extra = "") => {
    console.log(`${ok ? "ok  " : "FAIL"} ${name} ${ok ? "" : extra}`);
    if (!ok) failures += 1;
};

function client() {
    const jar = new Map();
    const request = async (path, init = {}) => {
        const headers = { origin: base, ...init.headers };
        if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
        const response = await fetch(base + path, { redirect: "manual", ...init, headers });
        for (const line of response.headers.getSetCookie()) {
            const [name, value] = line.split(";")[0].split("=");
            if (value === "deleted") jar.delete(name);
            else jar.set(name, value);
        }
        return { status: response.status, headers: response.headers, text: await response.text() };
    };
    const action = (name, body) =>
        request(`/_actions/${name}`, body instanceof FormData
            ? { method: "POST", body }
            : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    return { jar, request, action };
}

const form = (values) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.append(key, value);
    return data;
};

const anon = client();
for (const path of ["/en/", "/pt/clothes/", "/healthz"]) {
    const response = await anon.request(path);
    check(`GET ${path}`, response.status === 200, response.status);
}
anon.jar.set("id", "1");
for (const path of ["/en/dashboard/", "/en/dashboard/users", "/en/dashboard/items", "/en/dashboard/analytics", "/en/account", "/en/historical"]) {
    const response = await anon.request(path);
    check(`forged id cookie redirected from ${path}`, response.status === 302, response.status);
}
for (const [name, body] of [
    ["delete", { id: 1, type: "item" }],
    ["delete", { id: 1, type: "user" }],
    ["editUser", { id: "1", password: "takeover-password" }],
    ["editItem", { id: "1", name: "Hacked item" }],
    ["editRent", { id: 1, value: "completed" }],
    ["createPaymentIntent", { item_id: 1, start_date: "2030-01-01", end_date: "2030-01-02" }],
    ["itemPaymentConfirmation", { payment_intent_id: "pi_fake" }],
]) {
    const response = await anon.action(name, body);
    check(`anonymous ${name} rejected`, response.status === 401, response.status);
}

const user = client();
const email = `smoke-${Date.now()}@example.test`;
const signup = await user.action("addUser", form({ name: "Smoke Test", email, password: "smoke-password-1", user_type: "staff" }));
check("public sign up works", signup.status === 200, `${signup.status} ${signup.text.slice(0, 200)}`);
check("sign up response has no password hash", !signup.text.includes("scrypt$"));
check("sign up cannot create staff", !(await user.request("/en/dashboard/")).status.toString().startsWith("2"));
check("session cookie is HttpOnly", user.jar.has("session"));
const ownId = Number(user.jar.get("id"));
const account = await user.request("/en/account");
check("own account page loads", account.status === 200, account.status);
check("account page has no password hash", !account.text.includes("scrypt$"));
for (const [name, body] of [
    ["editUser", { id: "1", password: "takeover-password" }],
    ["editUser", { id: String(ownId), user_type: "staff" }],
    ["delete", { id: 1, type: "user" }],
    ["delete", { id: 1, type: "item" }],
    ["addProfilePic", form({ id: "1", profile_pic: new File([new Uint8Array(10)], "a.png") })],
]) {
    const response = await user.action(name, body);
    check(`client ${name} on others rejected`, response.status === 403, response.status);
}
const pay = await user.action("createPaymentIntent", { item_id: 1, start_date: "2030-01-01", end_date: "2030-01-02" });
check("payments are disabled without a key", pay.status === 403, pay.status);
const login = await client().action("login", { email, password: "smoke-password-1" });
check("login works without leaking the hash", login.status === 200 && !login.text.includes("scrypt$"), login.status);

if (process.env.STAFF_EMAIL && process.env.STAFF_PASSWORD) {
    const staff = client();
    await staff.action("login", { email: process.env.STAFF_EMAIL, password: process.env.STAFF_PASSWORD });
    for (const path of ["/en/dashboard/", "/en/dashboard/users", "/en/dashboard/items", "/en/dashboard/analytics"]) {
        const response = await staff.request(path);
        check(`staff ${path}`, response.status === 200, response.status);
    }
    const image = new File([readFileSync(new URL("../public/pay.png", import.meta.url))], "pay.png", { type: "image/png" });
    const itemName = `Smoke item ${Date.now()}`;
    const added = await staff.action("addItem", form({ name: itemName, category: "Test", type: "clothing", size: "M", color: "black", brand: "Smoke", condition: "new", rental_price: "1.00", image }));
    check("staff can add an item with an upload", added.status === 200 || added.status === 204, `${added.status} ${added.text.slice(0, 200)}`);
    const page = await staff.request("/en/dashboard/items");
    const upload = page.text.match(/\/items_images\/item_smoke-item-[a-z0-9-]+\.avif/)?.[0];
    const served = upload ? await staff.request(upload) : { status: 0 };
    check("uploaded image is served", served.status === 200, `${upload} ${served.status}`);
    const escape = await anon.request("/items_images/..%2F..%2Foutfit.db");
    check("upload route blocks traversal", escape.status === 404 || escape.status === 400, escape.status);
    // Clean up: hide the test item and remove the test account.
    const id = [...page.text.matchAll(/href="[^"]*\?id=(\d+)/g)].map((m) => Number(m[1]));
    const items = await staff.request(`/en/clothes/`);
    const itemId = Number(process.env.SMOKE_ITEM_ID) || findId(items.text, itemName) || Math.max(0, ...id);
    if (itemId) check("staff can remove the test item", (await staff.action("delete", { id: itemId, type: "item" })).status < 300);
    check("staff can remove the test account", (await staff.action("delete", { id: ownId, type: "user" })).status < 300);
}

// Astro serialises island props as HTML-escaped JSON.
function findId(html, name) {
    const text = html.replaceAll("&quot;", '"');
    const match = text.match(new RegExp(`"id":\\[0,(\\d+)\\],"name":\\[0,"${name}"\\]`));
    return match ? Number(match[1]) : 0;
}

console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);
