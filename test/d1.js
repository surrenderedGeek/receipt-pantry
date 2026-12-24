// A small stand-in for Cloudflare D1 on top of Node's built-in SQLite, enough for this app's queries.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";

export function makeDb() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const statement = (text, params = []) => ({
    bind: (...args) => statement(text, args),
    run: async () => (sql.prepare(text).run(...bindable(text, params)), { success: true }),
    first: async () => sql.prepare(text).get(...bindable(text, params)) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...bindable(text, params)) }),
  });
  return { sql, prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.run(); return []; } };
}

// D1 numbers parameters as ?1, ?2; node:sqlite takes those as named values.
function bindable(text, params) {
  if (!/\?\d/.test(text)) return params;
  return [Object.fromEntries(params.map((v, i) => [`?${i + 1}`, v]))];
}

export const PASSWORD = "a-long-test-password";
export function makeEnv(extra = {}) {
  return {
    DB: makeDb(),
    ASSETS: { fetch: async (request) => new Response("asset:" + new URL(request.url).pathname) },
    APP_PASSWORD: PASSWORD,
    CURRENCY: "EUR",
    TIMEZONE: "UTC",
    ...extra,
  };
}

// A signed-in caller of the worker.
export async function client(env, origin = "https://pantry.example") {
  const login = await worker.fetch(new Request(origin + "/login", { method: "POST", body: new URLSearchParams({ password: env.APP_PASSWORD }) }), env);
  const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  const send = (path, init = {}) => worker.fetch(new Request(origin + path, { ...init, headers: { cookie, ...init.headers } }), env);
  return {
    send,
    get: async (path) => (await send(path)).json(),
    post: async (path, body) => {
      const res = await send(path, { method: "POST", headers: { "x-pantry": "1" }, body: typeof body === "string" ? body : JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    },
  };
}
