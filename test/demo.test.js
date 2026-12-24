import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import worker from "../src/index.js";
import { makeEnv } from "./d1.js";
import { CATALOG, classify } from "../src/catalog.js";
import { buildItems, cheapest, eatFirst, groupByShop, historyFor, isUrgent, sumCheck } from "../public/js/logic.js";
import reading from "../src/demo/reading.json" with { type: "json" };

const demoEnv = () => makeEnv({ APP_PASSWORD: undefined, ANTHROPIC_API_KEY: "must-not-be-used", ANTHROPIC_BASE_URL: "http://127.0.0.1:1", DEMO: "1" });
const call = async (env, path, body) => {
  const res = await worker.fetch(new Request("http://localhost:8787" + path, body === undefined ? undefined : { method: "POST", headers: { "x-pantry": "1" }, body }), env);
  return { status: res.status, body: await res.json() };
};

test("the sample receipt adds up and has the video's food", () => {
  assert.equal(sumCheck(reading.lines, reading.total).sumOk, true);
  const keys = reading.lines.filter((l) => l.kind === "item").map((l) => classify(l).key);
  for (const k of ["green_beans", "tomatoes", "chicken"]) assert.ok(keys.includes(k), k);
  assert.ok(existsSync(new URL("../public/demo/receipt.jpg", import.meta.url)));
});

test("demo: replayed reading, eat first, ticks, and at least three shops in By shop", async () => {
  const env = demoEnv();
  assert.equal((await call(env, "/api/demo/reset", "{}")).status, 200);
  const read = (await call(env, "/api/read", "/9j/AAAA")).body;
  assert.equal(read.demo, true);
  assert.equal(read.shop, "Fernleaf Market");
  const saved = (await call(env, "/api/receipts", JSON.stringify(read))).body;
  assert.deepEqual(saved.ticked.sort(), ["Chicken", "Milk", "Tomatoes"]);

  const state = (await call(env, "/api/state")).body;
  const first = eatFirst(buildItems(state, CATALOG)).map((i) => i.key);
  for (const k of ["green_beans", "tomatoes", "chicken"]) assert.ok(first.includes(k), k + " in eat first: " + first);

  // The story of the demo: spinach from an earlier shop must be eaten now, and two shops have sold it.
  const eat = eatFirst(buildItems(state, CATALOG));
  assert.equal(first[0], "spinach", "first in eat first: " + first);
  assert.equal(eat[0].status.left, 1);
  assert.equal(isUrgent(eat[0]), true);
  assert.ok(!read.lines.some((l) => /spinach/i.test(l.name ?? "")), "spinach is not on the sample receipt");
  for (const [k, name] of [["spinach", "Spinach"], ["chicken", "Chicken"]]) {
    const price = cheapest(historyFor({ k, name }, state.purchases), state.today);
    assert.equal(price.mode, "cheapest", k);
    assert.deepEqual(price.rows.map((r) => r.shop), ["Fernleaf Market", "Pennybright Grocers"], k);
  }

  const open = state.shopping.filter((r) => !r.done).map((r) => ({ ...r, cheap: cheapest(historyFor(r, state.purchases), state.today) }));
  const groups = groupByShop(open);
  assert.ok(groups.filter((g) => g.shop).length >= 3, JSON.stringify(groups.map((g) => g.shop)));
  assert.deepEqual(groups.at(-1).rows.map((r) => r.name), ["Birthday candles"]);
});

test("demo meal ideas are the bundled ones", async () => {
  const env = demoEnv();
  await call(env, "/api/demo/reset", "{}");
  await call(env, "/api/meals", JSON.stringify({ stock: [{ key: "mushrooms", name: "Mushrooms", daysLeft: 1 }] }));
  const meals = (await call(env, "/api/state")).body.meals;
  assert.equal(meals.demo, true);
  assert.equal(meals.ideas[0].name, "Mushroom and pepper omelette");
});

test("demo data never replaces real receipts", async () => {
  const env = demoEnv();
  env.DB.sql.exec("INSERT INTO receipts VALUES ('r', 'Shop', '2026-01-01', 100, 'EUR', 1, 0, '2026-01-01')");
  assert.equal((await call(env, "/api/demo/reset", "{}")).status, 409);
});

test("there is no demo reset outside demo mode", async () => {
  const env = makeEnv({ DEMO: undefined });
  const res = await worker.fetch(new Request("http://localhost:8787/api/demo/reset", { method: "POST", headers: { "x-pantry": "1" } }), env);
  assert.equal(res.status, 401);
});
