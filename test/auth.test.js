import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { client, makeEnv } from "./d1.js";

const at = (env, path, init, origin = "https://pantry.example") => worker.fetch(new Request(origin + path, init), env);

test("without a password, or with a short one, nothing is served", async () => {
  for (const APP_PASSWORD of [undefined, "", "short"]) {
    const env = makeEnv({ APP_PASSWORD });
    for (const path of ["/", "/api/state", "/js/app.js", "/login", "/demo/receipt.jpg"]) {
      assert.equal((await at(env, path)).status, 503, `${path} with ${APP_PASSWORD}`);
    }
  }
});

test("demo mode does not open a public address", async () => {
  const env = makeEnv({ APP_PASSWORD: undefined, DEMO: "1" });
  assert.equal((await at(env, "/api/state")).status, 503);
  assert.equal((await at(env, "/api/state", undefined, "https://pantry.example.workers.dev")).status, 503);
  assert.equal((await at(env, "/api/state", undefined, "http://localhost:8787")).status, 200);
  assert.equal((await at(env, "/api/state", undefined, "http://192.168.1.20:8787")).status, 200);
  const withPassword = makeEnv({ DEMO: "1" });
  assert.equal((await at(withPassword, "/api/state")).status, 401);
});

test("signed out: only the sign-in page", async () => {
  const env = makeEnv();
  assert.equal(await (await at(env, "/")).text(), "asset:/login.html");
  for (const path of ["/api/state", "/api/catalog", "/js/app.js", "/index.html", "/pics/1f345.svg"]) assert.equal((await at(env, path)).status, 401, path);
  assert.equal((await at(env, "/api/state", { headers: { cookie: "pantry_session=9999999999.forged" } })).status, 401);
});

test("the right password signs in; changing it signs out", async () => {
  const env = makeEnv();
  const c = await client(env);
  assert.equal((await c.send("/api/state")).status, 200);
  env.APP_PASSWORD = "a-different-long-password";
  assert.equal((await c.send("/api/state")).status, 401);
});

test("the session cookie is HttpOnly, Secure and SameSite=Strict", async () => {
  const env = makeEnv();
  const res = await at(env, "/login", { method: "POST", body: new URLSearchParams({ password: env.APP_PASSWORD }) });
  const cookie = res.headers.get("set-cookie");
  for (const part of ["HttpOnly", "SameSite=Strict", "Secure"]) assert.ok(cookie.includes(part), part);
  assert.match(res.headers.get("content-security-policy"), /default-src 'none'/);
  // "no-referrer" would make the browser's sign-in form send "Origin: null" and be refused.
  assert.equal(res.headers.get("referrer-policy"), "same-origin");
});

test("ten wrong passwords lock that address for a while", async () => {
  const env = makeEnv();
  const attempt = (password, ip = "203.0.113.5") => at(env, "/login", { method: "POST", headers: { "cf-connecting-ip": ip }, body: new URLSearchParams({ password }) });
  for (let i = 0; i < 10; i++) assert.equal((await attempt("wrong")).headers.get("location"), "/?wrong");
  const locked = await attempt(env.APP_PASSWORD);
  assert.equal(locked.headers.get("location"), "/?locked");
  assert.equal(locked.headers.get("set-cookie"), null);
  assert.ok((await attempt(env.APP_PASSWORD, "203.0.113.9")).headers.get("set-cookie"));
});

test("writes need the page's header and the same origin", async () => {
  const env = makeEnv();
  const c = await client(env);
  const body = JSON.stringify({ name: "Milk" });
  assert.equal((await c.send("/api/shopping/add", { method: "POST", body })).status, 403);
  assert.equal((await c.send("/api/shopping/add", { method: "POST", body, headers: { "x-pantry": "1", origin: "https://evil.example" } })).status, 403);
  assert.equal((await c.send("/api/shopping/add", { method: "POST", body, headers: { "x-pantry": "1", origin: "https://pantry.example" } })).status, 200);
});

test("the sample receipt is only served in demo mode", async () => {
  const c = await client(makeEnv());
  assert.equal((await c.send("/demo/receipt.jpg")).status, 404);
});
