// The Worker: sign-in gate, API, and the static page.
import { checkPassword, configured, hasSession, makeSession, MIN_PASSWORD, openDemo, sessionCookie } from "./auth.js";
import { CATALOG, findInCatalog, PLACES } from "./catalog.js";
import { normName } from "../public/js/logic.js";
import { provider } from "./ai/index.js";
import * as db from "./db.js";
import { seedDemo } from "./demo/seed.js";
import { HttpError, json, secure, text } from "./http.js";
import { cents, toPurchases, toReview } from "./receipt.js";

const MAX_IMAGE_CHARS = 4_000_000; // base64 characters, about 3 MB of JPEG; the page resizes photos well below this
const PUBLIC = new Set(["/login.css", "/icon.svg"]);

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error("request failed:", error?.name, error?.message);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
};

// "Today" in the household's time zone (the TIMEZONE setting).
export function todayIn(zone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const sameOrigin = (request, url) => {
  const origin = request.headers.get("origin");
  return !origin || origin === url.origin;
};

async function asset(env, url, path, cache) {
  return secure(await env.ASSETS.fetch(new Request(new URL(path, url))), cache);
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const open = openDemo(env, url);

  if (!open && !configured(env)) {
    return text(`Not set up. Set the APP_PASSWORD secret (at least ${MIN_PASSWORD} characters) to use this app. See the README.`, 503);
  }
  if (request.method === "POST" && !sameOrigin(request, url)) return text("Forbidden", 403);

  if (!open && !(await hasSession(env, request))) {
    if (PUBLIC.has(path)) return asset(env, url, path, "public, max-age=3600");
    if (path === "/login" && request.method === "POST") return login(request, env, url);
    if ((path === "/" || path === "/login") && request.method === "GET") return asset(env, url, "/login.html");
    return text("Sign in first.", 401);
  }

  if (path === "/logout" && request.method === "POST") {
    return text("", 303, { location: "/", "set-cookie": sessionCookie(url, "") });
  }
  if (path.startsWith("/api/")) return api(request, env, url, path.slice(5));
  if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", 405);
  if (path === "/" || path === "/login") return asset(env, url, "/index.html");
  if (path.startsWith("/demo/") && env.DEMO !== "1") return text("Not found", 404);
  return asset(env, url, path, path.startsWith("/pics/") ? "public, max-age=604800" : "no-cache");
}

async function login(request, env, url) {
  const body = await request.text();
  const password = body.length > 2000 ? "" : new URLSearchParams(body).get("password") || "";
  const result = await checkPassword(env, request, password);
  if (result === "ok") return text("", 303, { location: "/", "set-cookie": sessionCookie(url, await makeSession(env)) });
  return text("", 303, { location: `/?${result}` });
}

async function readJson(request, limit = 200_000) {
  const body = await request.text();
  if (body.length > limit) throw new HttpError(413, "Too much data.");
  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new HttpError(400, "Bad request.");
  }
}

const need = (value, message) => {
  if (!value) throw new HttpError(400, message);
  return value;
};
const short = (value, max = 80) => String(value ?? "").trim().slice(0, max);

async function api(request, env, url, name) {
  const today = todayIn(env.TIMEZONE);
  const found = provider(env, today);
  const reader = found && !found.error ? found : null;
  const setupError = found?.error || "";

  if (request.method === "GET" && name === "state") {
    const since = new Date(Date.parse(today) - db.HISTORY_DAYS * 864e5).toISOString().slice(0, 10);
    const head = JSON.stringify({ today, currency: env.CURRENCY || "EUR", demo: env.DEMO === "1", reader: !!reader, where: reader?.where || "", setupError });
    return json(`${head.slice(0, -1)},${await db.stateJson(env, since)}}`);
  }
  if (request.method === "GET" && name === "catalog") return json(CATALOG);
  if (request.method !== "POST") throw new HttpError(405, "Method not allowed.");
  // A header a plain cross-site form cannot set.
  if (request.headers.get("x-pantry") !== "1") throw new HttpError(403, "Forbidden.");

  if (name === "read") {
    if (!reader) throw new HttpError(503, setupError || "No AI is set up, so receipts cannot be read. Set ANTHROPIC_API_KEY or choose an open model: see \"Choose your AI\" in the README.");
    // The body is the photo as base64 text. It is passed on to the reader and not kept.
    const data = await request.text();
    if (data.length > MAX_IMAGE_CHARS) throw new HttpError(413, "That photo is too large.");
    const mediaType = data.startsWith("/9j/") ? "image/jpeg" : data.startsWith("iVBOR") ? "image/png" : null;
    if (!mediaType || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(415, "Send a JPEG or PNG photo.");
    const review = toReview(await reader.readReceipt({ data, mediaType }), today);
    const duplicate = review.shop ? await db.sameReceipt(env, review.shop, review.date, cents(review.total)) : false;
    return json({ ...review, currency: review.currency || env.CURRENCY || "EUR", duplicate, demo: reader.demo });
  }

  const body = await readJson(request);

  if (name === "receipts") {
    const { shop, day, rows, total, sumOk } = toPurchases(body, today);
    if (!body.anyway && (await db.sameReceipt(env, shop, day, cents(total)))) {
      return json({ error: "A receipt with this shop, date and total is already saved.", duplicate: true }, 409);
    }
    const bought = new Set(rows.flatMap((r) => (r.item_key ? [r.item_key, normName(r.name), normName(r.raw)] : [normName(r.name)])));
    const ticked = (await db.openShopping(env)).filter((s) => bought.has(s.k) || bought.has(normName(s.name)) || bought.has(findInCatalog(s.name)?.key));
    const currency = /^[A-Z]{3}$/.test(body.currency) ? body.currency : env.CURRENCY || "EUR";
    await db.saveReceipt(env, { id: crypto.randomUUID(), shop, day, totalCents: cents(total), currency, sumOk, demo: env.DEMO === "1" }, rows, ticked.map((s) => s.id));
    return json({ saved: rows.filter((r) => r.item_key).length, ticked: ticked.map((s) => s.name) });
  }
  if (name === "receipts/delete") {
    await db.deleteReceipt(env, need(short(body.id), "Which receipt?"));
  } else if (name === "mark") {
    if (!["finished", "have"].includes(body.state)) throw new HttpError(400, "Unknown mark.");
    const id = crypto.randomUUID();
    await db.addMark(env, need(short(body.key), "Which item?"), body.state, id);
    return json({ id });
  } else if (name === "mark/undo") {
    await db.removeMark(env, need(short(body.id), "Which mark?"));
  } else if (name === "place") {
    if (!PLACES.slice(0, 4).includes(body.place)) throw new HttpError(400, "Unknown place.");
    await db.setPlace(env, need(short(body.key), "Which item?"), body.place);
  } else if (name === "shopping/add") {
    const item = need(short(body.name), "What should go on the list?");
    await db.addShopping(env, item, short(body.key) || findInCatalog(item)?.key || null);
  } else if (name === "shopping/tick") {
    await db.tickShopping(env, need(short(body.id), "Which row?"), body.done === true);
  } else if (name === "shopping/remove") {
    await db.removeShopping(env, need(short(body.id), "Which row?"));
  } else if (name === "meals") {
    if (!reader) throw new HttpError(503, setupError || "No AI is set up, so there are no meal ideas. See \"Choose your AI\" in the README.");
    if (!Array.isArray(body.stock) || !body.stock.length) throw new HttpError(400, "There is no food to cook with yet.");
    const stock = body.stock.slice(0, 60).map((s) => ({ key: short(s?.key), name: short(s?.name), daysLeft: Number(s?.daysLeft) || 0 }));
    const ideas = (await reader.suggestMeals(stock)).slice(0, 8).map((m) => ({
      name: short(m?.name), minutes: Math.max(0, Math.round(Number(m?.minutes) || 0)), how: short(m?.how, 400),
      uses: (Array.isArray(m?.uses) ? m.uses : []).slice(0, 12).map((k) => short(k)),
      extras: (Array.isArray(m?.extras) ? m.extras : []).slice(0, 12).map((k) => short(k)),
    }));
    await db.setMeals(env, { at: new Date().toISOString(), demo: reader.demo, ideas });
  } else if (name === "demo/reset" && env.DEMO === "1") {
    await seedDemo(env, today);
  } else {
    throw new HttpError(404, "Not found.");
  }
  return json({ ok: true });
}
