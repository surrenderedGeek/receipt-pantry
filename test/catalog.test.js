import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { CATALOG, CATEGORIES, classify, findInCatalog, PLACES } from "../src/catalog.js";
import { normName } from "../public/js/logic.js";

test("the starter catalog is well formed", () => {
  const keys = new Set();
  const names = new Map();
  for (const item of CATALOG.items) {
    assert.ok(!keys.has(item.key), "duplicate key " + item.key);
    keys.add(item.key);
    assert.ok(!/^(x_|frozen_(?!peas|fries|pizza))/.test(item.key), "reserved prefix " + item.key);
    assert.ok(CATEGORIES.includes(item.category) && PLACES.includes(item.place) && item.days > 0, item.key);
    assert.ok(existsSync(new URL(`../public/pics/${item.pic}.svg`, import.meta.url)), "picture for " + item.key);
    for (const n of [item.name, ...item.also]) {
      assert.ok(!names.has(normName(n)) || names.get(normName(n)) === item.key, "two items are called " + n);
      names.set(normName(n), item.key);
    }
  }
  for (const c of Object.values(CATALOG.categories)) assert.ok(existsSync(new URL(`../public/pics/${c.pic}.svg`, import.meta.url)));
});

test("plain names, sizes and harmless words find the item", () => {
  assert.equal(findInCatalog("Green Beans").key, "green_beans");
  assert.equal(findInCatalog("Organic tomatoes 500g").key, "tomatoes");
  assert.equal(findInCatalog("Semi-skimmed milk 1 L").key, "milk");
});

test("something merely similar is never filed as something else", () => {
  assert.equal(findInCatalog("Coconut milk").key, "coconut_milk");
  for (const name of ["Oat milk", "Milk chocolate eggs", "Tomato soup", "Chicken stock", "Rice vinegar"]) {
    assert.equal(findInCatalog(name), null, name);
    assert.equal(classify({ name, category: "other" }).name, name);
  }
});

test("an unknown item keeps its name and gets a place and life from its category", () => {
  const c = classify({ name: "Pak choi", category: "vegetables" });
  assert.deepEqual([c.key, c.name, c.place, c.days, c.known], ["x_pak_choi", "Pak choi", "fridge", 7, false]);
  assert.equal(classify({ name: "Kulfi", category: "frozen" }).place, "freezer");
  assert.equal(classify({ name: "Something odd", category: "not-a-category" }).category, "other");
  assert.ok(classify({ name: "Something odd", category: "not-a-category" }).key);
});

test("names in other scripts still get their own item", () => {
  const a = classify({ name: "豆腐干", category: "other" });
  const b = classify({ name: "紫菜", category: "other" });
  assert.notEqual(a.key, b.key);
});

test("frozen food is kept apart from fresh and lasts longer", () => {
  const c = classify({ name: "Green beans", category: "frozen", place: "freezer" });
  assert.deepEqual([c.key, c.place, c.days], ["frozen_green_beans", "freezer", 90]);
});

test("things that are not food or household goods are kept off the shelves", () => {
  assert.equal(classify({ name: "Socks", category: "non_grocery" }).key, null);
});
