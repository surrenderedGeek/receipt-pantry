// Sign-in for one household: a shared password (the APP_PASSWORD secret) and a signed, HttpOnly session cookie.
// Without a long enough password the app serves nothing. Changing the password signs every device out.
const enc = new TextEncoder();
export const COOKIE = "pantry_session";
export const MIN_PASSWORD = 12;
const MAX_AGE = 90 * 86400;
const MAX_FAILS = 10; // per address, in the window below
const MAX_FAILS_ALL = 100;
const WINDOW = 10 * 60;

export const configured = (env) => typeof env.APP_PASSWORD === "string" && env.APP_PASSWORD.length >= MIN_PASSWORD;

// Demo mode skips sign-in, but only when the address is this computer or the home network. A deployed Worker is
// reached through a public host name, so DEMO=1 there does not open anything.
export function isLocalHost(host) {
  return /^(localhost|127\.0\.0\.1|\[::1\]|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/.test(host);
}
export const openDemo = (env, url) => env.DEMO === "1" && isLocalHost(url.hostname);

async function sign(env, body) {
  const key = await crypto.subtle.importKey("raw", enc.encode("session:" + env.APP_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(mac))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeSession(env, now = Date.now()) {
  const exp = String(Math.floor(now / 1000) + MAX_AGE);
  return `${exp}.${await sign(env, exp)}`;
}

export async function hasSession(env, request, now = Date.now()) {
  if (!configured(env)) return false;
  const found = (request.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!found) return false;
  const [exp, mac] = found.slice(COOKIE.length + 1).split(".");
  if (!mac || !(Number(exp) * 1000 > now)) return false;
  return same(mac, await sign(env, exp));
}

export function sessionCookie(url, value) {
  const secureFlag = url.protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict${secureFlag}; Max-Age=${value ? MAX_AGE : 0}`;
}

// Returns "ok", "wrong" or "locked". Wrong tries are counted in D1.
export async function checkPassword(env, request, password, now = Date.now()) {
  const sec = Math.floor(now / 1000);
  const who = request.headers.get("cf-connecting-ip") || "local";
  const row = await env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(who = ?1), 0) AS mine FROM login_fail WHERE at > ?2")
    .bind(who, sec - WINDOW).first();
  if (row.mine >= MAX_FAILS || row.total >= MAX_FAILS_ALL) return "locked";
  if (configured(env) && same(await sign(env, "pw:" + password), await sign(env, "pw:" + env.APP_PASSWORD))) return "ok";
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_fail WHERE at <= ?1").bind(sec - WINDOW),
    env.DB.prepare("INSERT INTO login_fail (who, at) VALUES (?1, ?2)").bind(who, sec),
  ]);
  return "wrong";
}
