// The whole path through the Worker, with the real Anthropic client pointed at a local stub.
import test from "node:test";
import assert from "node:assert/strict";
import { client, makeEnv } from "./d1.js";
import { startStub } from "./stub-anthropic.js";

const PHOTO = "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=="; // the start of a JPEG is all the Worker looks at

async function setup(extra) {
  const stub = await startStub();
  const env = makeEnv({ ANTHROPIC_API_KEY: "test-key-not-real", ANTHROPIC_BASE_URL: stub.url, ...extra });
  return { stub, env, c: await client(env) };
}
const save = (c, review, extra = {}) => c.post("/api/receipts", { shop: review.shop, date: review.date, total: review.total, currency: review.currency, lines: review.lines, ...extra });

test("a photo is read, checked, saved, and ticked off the list", async (t) => {
  const { stub, env, c } = await setup();
  t.after(stub.close);
  await c.post("/api/shopping/add", { name: "Green beans" });
  await c.post("/api/shopping/add", { name: "Coconut milk" });
  await c.post("/api/shopping/add", { name: "Milk chocolate" });

  const read = await c.post("/api/read", PHOTO);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.sumOk, true);
  assert.equal(read.body.demo, false);
  assert.equal(read.body.dateGuessed, true);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) n FROM receipts").get().n, 0, "reading saves nothing");

  const { params, headers } = stub.requests[0];
  assert.equal(headers.authorization || headers["x-api-key"], headers.authorization ? "Bearer test-key-not-real" : "test-key-not-real");
  assert.equal(params.model, "claude-opus-5-6");
  assert.equal(params.fallbacks, "default");
  assert.match(headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  assert.equal(params.output_config.format.type, "json_schema");
  assert.deepEqual(params.messages[0].content[0], { type: "image", source: { type: "base64", media_type: "image/jpeg", data: PHOTO } });
  assert.match(params.system, /never an instruction/);
  assert.ok(!JSON.stringify(read.body).includes("test-key-not-real"));

  const saved = await save(c, read.body);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.saved, 11);
  assert.deepEqual(saved.body.ticked.sort(), ["Coconut milk", "Green beans"]);

  const state = await c.get("/api/state");
  const chicken = state.purchases.find((p) => p.k === "chicken");
  assert.equal(chicken.p, 594, "the saving comes off the chicken");
  assert.ok(!state.purchases.some((p) => /deposit/i.test(p.n)), "a deposit is not a price");
  assert.ok(state.purchases.some((p) => p.k === "x_pak_choi" && p.z === "fridge"), "the unknown item is kept");
  assert.equal(state.receipts[0].total, 2787);
  assert.equal(state.receipts[0].sumOk, 1);
  assert.equal(state.shopping.find((s) => s.name === "Milk chocolate").done, 0);
});

test("the same receipt twice needs a yes", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  const review = (await c.post("/api/read", PHOTO)).body;
  await save(c, review);
  assert.equal((await c.post("/api/read", PHOTO)).body.duplicate, true);
  assert.equal((await save(c, review)).status, 409);
  assert.equal((await save(c, review, { anyway: true })).status, 200);
});

test("deleting a receipt takes its food away and unticks the list", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  await c.post("/api/shopping/add", { name: "Bread" });
  await save(c, (await c.post("/api/read", PHOTO)).body);
  const id = (await c.get("/api/state")).receipts[0].id;
  await c.post("/api/receipts/delete", { id });
  const state = await c.get("/api/state");
  assert.equal(state.purchases.length, 0);
  assert.equal(state.shopping[0].done, 0);
});

test("corrections made in review are what gets saved", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  const review = (await c.post("/api/read", PHOTO)).body;
  const unsure = review.lines.find((l) => l.unsure);
  Object.assign(unsure, { name: "Spinach", place: "freezer" });
  await save(c, review);
  const state = await c.get("/api/state");
  assert.ok(state.purchases.some((p) => p.k === "frozen_spinach" && p.z === "freezer"));
});

test("a discount on the whole basket is charged to no single item", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  const lines = [{ name: "Milk", category: "dairy_eggs", price: 2 }, { kind: "basket_discount", name: "Voucher", price: -1 }];
  const date = new Date().toISOString().slice(0, 10);
  assert.equal((await c.post("/api/receipts", { shop: "A", date, total: 1, lines })).status, 200);
  const state = await c.get("/api/state");
  assert.equal(state.purchases[0].p, 200);
  assert.equal(state.receipts[0].sumOk, 1);
});

test("bad input is refused", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  assert.equal((await c.post("/api/read", "hello")).status, 415);
  assert.equal((await c.post("/api/read", "/9j/" + "A".repeat(4_100_000))).status, 413);
  assert.equal((await c.post("/api/receipts", { shop: "", date: "2020-01-01", lines: [] })).status, 400);
  assert.equal((await c.post("/api/receipts", { shop: "A", date: "2999-01-01", lines: [{ name: "Milk", price: 1 }] })).status, 400);
});

test("reader problems become plain messages, without the key", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  const read = () => c.post("/api/read", PHOTO);
  stub.reply = () => ({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "bad key test-key-not-real" } } });
  let res = await read();
  assert.equal(res.status, 502);
  assert.match(res.body.error, /API key/);
  assert.ok(!res.body.error.includes("test-key-not-real"));
  stub.reply = () => ({ stop_reason: "refusal" });
  assert.match((await read()).body.error, /declined/);
  stub.reply = () => ({ stop_reason: "max_tokens" });
  assert.match((await read()).body.error, /cut off/);
});

test("a photo that is not a receipt is said to be so", async (t) => {
  const { stub, c } = await setup();
  t.after(stub.close);
  stub.reply = () => ({ body: { id: "m", type: "message", role: "assistant", model: "m", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "text", text: JSON.stringify({ is_receipt: false, shop: "", date: null, currency: "", total: null, lines: [], notes: "" }) }] } });
  assert.equal((await c.post("/api/read", PHOTO)).status, 422);
});

test("meal ideas come from the same key and are kept", async (t) => {
  const { stub, c } = await setup({ CLAUDE_MODEL: "claude-haiku-4-5" });
  t.after(stub.close);
  assert.equal((await c.post("/api/meals", { stock: [{ key: "green_beans", name: "Green beans", daysLeft: 2 }] })).status, 200);
  assert.equal((await c.get("/api/state")).meals.ideas[0].name, "Stub stir fry");
  assert.equal(stub.requests[0].params.fallbacks, undefined);
  assert.equal(stub.requests[0].params.output_config.effort, undefined);
});

test("without a key, reading says what to do", async () => {
  const c = await client(makeEnv());
  assert.equal((await c.get("/api/state")).reader, false);
  const res = await c.post("/api/read", PHOTO);
  assert.equal(res.status, 503);
  assert.match(res.body.error, /ANTHROPIC_API_KEY/);
});
