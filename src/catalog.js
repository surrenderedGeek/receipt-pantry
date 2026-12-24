// Turns a receipt line into a pantry item, using catalog/items.json.
// Matching is deliberately strict: a line is a catalog item only when its plain English name is that item's name
// or one of its other names. Anything else keeps its own name, with place and shelf life from its category.
// So "coconut milk" is never filed as "milk".
import catalog from "../catalog/items.json" with { type: "json" };
import { normName } from "../public/js/logic.js";

export const CATALOG = catalog;
export const PLACES = ["fridge", "freezer", "cupboard", "household", "none"];
export const CATEGORIES = Object.keys(catalog.categories);
const FREEZER_DAYS = 90;

// Words that do not change what the thing is.
const PLAIN = /\b(organic|bio|fresh|loose|free range|large|small|medium)\b/g;
const SIZE = /\b(\d+([.,]\d+)?\s*(x|kg|g|l|ml|cl|pk|pack|pcs?)|\d+)\b/g;

const byName = new Map();
for (const item of catalog.items) {
  for (const name of [item.name, ...(item.also || [])]) byName.set(normName(name), item);
}

export function findInCatalog(name) {
  const n = normName(name);
  if (byName.has(n)) return byName.get(n);
  const plain = n.replace(SIZE, " ").replace(PLAIN, " ").replace(/\s+/g, " ").trim();
  return byName.get(plain) || null;
}

const slug = (s) => normName(s).replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "item";

// name, category, place (as chosen by the reader or the user, may be empty) -> what the pantry stores.
export function classify({ name, category, place }) {
  const cat = catalog.categories[category] ? category : "other";
  const hit = findInCatalog(name);
  const base = hit || catalog.categories[hit ? hit.category : cat];
  const where = PLACES.includes(place) ? place : cat === "frozen" ? "freezer" : base.place;
  if (where === "none") return { key: null, name: String(name).trim(), category: cat, place: "none", days: 0, pic: catalog.categories.non_grocery.pic, known: false };

  // The same food bought frozen is a different thing on the shelf, with a much longer life.
  const frozenTwin = hit && where === "freezer" && hit.place !== "freezer";
  if (hit && !frozenTwin) {
    return { key: hit.key, name: hit.name, category: hit.category, place: where, days: hit.days, pic: hit.pic, known: true };
  }
  const clean = String(name).trim().replace(/\s+/g, " ").slice(0, 80) || "Unknown item";
  if (frozenTwin) {
    return { key: "frozen_" + hit.key, name: `${hit.name} (frozen)`, category: "frozen", place: where, days: Math.max(FREEZER_DAYS, hit.days), pic: hit.pic, known: true };
  }
  const defaults = catalog.categories[cat];
  const days = where === "freezer" ? Math.max(FREEZER_DAYS, defaults.days) : defaults.days || 30;
  return { key: "x_" + slug(clean), name: clean, category: cat, place: where, days, pic: defaults.pic, known: false };
}
