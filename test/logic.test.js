import test from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../src/catalog.js";
import { buildItems, cheapest, daysPerUnit, eatFirst, groupByShop, historyFor, runningLow, statusOf, sumCheck, unitPrice } from "../public/js/logic.js";

const today = "2026-06-20";
const buy = (k, d, extra = {}) => ({ k, n: k, c: "vegetables", z: "fridge", q: 1, a: null, u: "piece", p: 100, d, s: "Shop A", ...extra });
const state = (purchases, extra = {}) => ({ today, purchases, marks: [], places: [], ...extra });

test("status follows the age of the last purchase", () => {
  const item = { life: 10, buys: [{ d: "2026-06-10" }] };
  assert.equal(statusOf(item, null, "2026-06-12").st, "good");
  assert.equal(statusOf(item, null, "2026-06-17").st, "soon");
  assert.equal(statusOf(item, null, "2026-06-22").st, "maybe");
  assert.equal(statusOf(item, null, "2026-06-30").st, "gone");
});

test("finished hides an item until it is bought again", () => {
  const marks = [{ k: "tomatoes", state: "finished", at: "2026-06-18T10:00:00Z" }];
  const gone = buildItems(state([buy("tomatoes", "2026-06-17")], { marks }), CATALOG)[0];
  assert.equal(gone.status.marked, "finished");
  const back = buildItems(state([buy("tomatoes", "2026-06-17"), buy("tomatoes", "2026-06-19")], { marks }), CATALOG)[0];
  assert.equal(back.status.st, "good");
});

test("still have it keeps an old item around", () => {
  const marks = [{ k: "tomatoes", state: "have", at: "2026-06-20T08:00:00Z" }];
  const item = buildItems(state([buy("tomatoes", "2026-06-01")], { marks }), CATALOG)[0];
  assert.equal(item.status.st, "good");
});

test("days per unit is learned from finished taps", () => {
  const buys = [{ d: "2026-05-01", q: 2 }, { d: "2026-05-10", q: 1 }];
  assert.deepEqual(daysPerUnit(7, buys, []), { dpu: 7, learned: 0 });
  assert.deepEqual(daysPerUnit(7, buys, ["2026-05-07T10:00:00Z"]), { dpu: 5, learned: 1 });
  assert.deepEqual(daysPerUnit(7, buys, ["2026-05-07T10:00:00Z", "2026-05-15T10:00:00Z"]), { dpu: 4, learned: 2 });
});

test("eat first lists fresh food with a week or less, soonest first; never the freezer", () => {
  const items = buildItems(state([
    buy("tomatoes", "2026-06-19"), buy("green_beans", "2026-06-17"), buy("rice", "2026-06-19", { z: "cupboard", c: "grains_pasta_rice" }),
    buy("frozen_peas", "2026-03-24", { z: "freezer", c: "frozen" }),
  ]), CATALOG);
  assert.deepEqual(eatFirst(items).map((i) => i.key), ["green_beans", "tomatoes"]);
});

test("a finished item is running low", () => {
  const marks = [{ k: "milk", state: "finished", at: "2026-06-19T10:00:00Z" }];
  assert.deepEqual(runningLow(buildItems(state([buy("milk", "2026-06-15")], { marks }), CATALOG)).map((i) => i.key), ["milk"]);
});

test("unit price is per kilo or litre when measured, else per piece", () => {
  assert.deepEqual(unitPrice({ p: 300, q: 1, a: 1.5, u: "kg" }), { unit: "kg", price: 200 });
  assert.deepEqual(unitPrice({ p: 600, q: 2, a: 0.75, u: "l" }), { unit: "l", price: 400 });
  assert.deepEqual(unitPrice({ p: 300, q: 3, a: null, u: "piece" }), { unit: "piece", price: 100 });
  assert.equal(unitPrice({ p: 0, q: 1, u: "piece" }), null);
  assert.equal(unitPrice({ p: 100, q: 1, a: null, u: "kg" }), null);
});

test("the cheapest shop compares like with like, recent prices first", () => {
  const kg = (s, d, p, a) => ({ s, d, p, q: 1, a, u: "kg" });
  const c = cheapest([kg("Shop A", "2026-06-01", 300, 1), kg("Shop B", "2026-06-02", 200, 0.5)], today);
  assert.equal(c.mode, "cheapest");
  assert.equal(c.rows[0].shop, "Shop A"); // 3.00 per kg beats 4.00 per kg, although B's line was smaller
  const old = cheapest([kg("Shop B", "2025-12-01", 100, 1), kg("Shop A", "2026-06-01", 300, 1), kg("Shop C", "2026-06-05", 280, 1)], today);
  assert.equal(old.rows[0].shop, "Shop C"); // the half-year-old price does not count while recent ones compare
  assert.equal(cheapest([kg("Shop A", "2026-06-01", 300, 1), { s: "Shop B", d: "2026-06-02", p: 50, q: 1, u: "piece" }], today).mode, "last");
  assert.equal(cheapest([], today), null);
});

test("by shop: most items first, things without a price in their own group", () => {
  const purchases = [buy("milk", "2026-06-01", { s: "Shop A", p: 120 }), buy("milk", "2026-06-02", { s: "Shop B", p: 100 }), buy("eggs", "2026-06-02", { s: "Shop B" }), buy("rice", "2026-06-02", { s: "Shop A" })];
  const rows = ["milk", "eggs", "rice", "Candles"].map((name) => ({ name, k: name === "Candles" ? null : name }));
  const groups = groupByShop(rows.map((r) => ({ ...r, cheap: cheapest(historyFor(r, purchases), today) })));
  assert.deepEqual(groups.map((g) => [g.shop, g.rows.map((r) => r.name)]), [["Shop B", ["milk", "eggs"]], ["Shop A", ["rice"]], [null, ["Candles"]]]);
});

test("a list row only matches by key or the exact name", () => {
  const purchases = [buy("milk", "2026-06-01", { n: "Milk" })];
  assert.equal(historyFor({ name: "Milk chocolate", k: null }, purchases).length, 0);
  assert.equal(historyFor({ name: "MILK", k: null }, purchases).length, 1);
});

test("the sum check allows two cents of rounding", () => {
  assert.equal(sumCheck([{ price: 1.1 }, { price: 2.2 }], 3.3).sumOk, true);
  assert.equal(sumCheck([{ price: 1 }], 1.02).sumOk, true);
  assert.equal(sumCheck([{ price: 1 }], 1.5).sumOk, false);
  assert.equal(sumCheck([{ price: 1 }], null).sumOk, false);
});
