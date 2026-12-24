// What a receipt reading must look like, and how it is checked and saved. Everything that comes from a photo or
// from the browser is data: it is length capped, type checked and never run or followed.
import { classify, CATEGORIES, PLACES } from "./catalog.js";
import { HttpError } from "./http.js";
import { sumCheck } from "../public/js/logic.js";

export const MAX_LINES = 200;
export const UNITS = ["piece", "kg", "l"];
export const KINDS = ["item", "discount", "basket_discount", "deposit"];

const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const cents = (v) => (num(v) === null ? null : Math.round(v * 100));
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s);

export function cleanLine(l) {
  const kind = KINDS.includes(l?.kind) ? l.kind : "item";
  const unit = UNITS.includes(l?.unit) ? l.unit : "piece";
  const qty = num(l?.qty);
  const amount = num(l?.amount);
  return {
    kind,
    raw: str(l?.raw, 120),
    name: str(l?.name, 80) || str(l?.raw, 80) || "Unknown item",
    category: CATEGORIES.includes(l?.category) ? l.category : "other",
    place: PLACES.includes(l?.place) ? l.place : "",
    qty: qty !== null && qty > 0 && qty <= 999 ? qty : 1,
    unit,
    amount: unit !== "piece" && amount !== null && amount > 0 && amount <= 1000 ? amount : null,
    price: num(l?.price) === null || Math.abs(l.price) > 100000 ? 0 : cents(l.price) / 100,
    unsure: l?.unsure === true,
  };
}

// The reader's answer -> the review screen. Lines are classified so the user sees where each one will go.
export function toReview(reading, today) {
  if (!reading || reading.is_receipt !== true || !Array.isArray(reading.lines) || !reading.lines.length) {
    throw new HttpError(422, "That does not look like a readable receipt. Try a flatter, sharper photo of the whole receipt.");
  }
  const lines = reading.lines.slice(0, MAX_LINES).map(cleanLine).map((l) => {
    if (l.kind !== "item") return l;
    const c = classify(l);
    return { ...l, place: c.place, key: c.key, pic: c.pic, days: c.days, known: c.known };
  });
  const day = str(reading.date, 10);
  const total = num(reading.total);
  return {
    shop: str(reading.shop, 60),
    date: isDay(day) && day <= today ? day : today,
    dateGuessed: !(isDay(day) && day <= today),
    currency: /^[A-Z]{3}$/.test(reading.currency) ? reading.currency : null,
    total,
    lines,
    truncated: reading.lines.length > MAX_LINES,
    notes: str(reading.notes, 400),
    ...sumCheck(lines, total),
  };
}

// Reviewed lines -> purchase rows. A discount lowers what was paid for the item line above it. A discount on
// the whole basket counts in the total only, as it belongs to no single item. A deposit is money paid at the
// till but not the price of the food, so it is left out of prices.
export function toPurchases(body, today) {
  const shop = str(body?.shop, 60);
  const day = str(body?.date, 10);
  if (!shop) throw new HttpError(400, "Please fill in the shop name.");
  if (!isDay(day) || day > today) throw new HttpError(400, "Please give a date that is today or earlier.");
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > MAX_LINES) throw new HttpError(400, "A receipt needs between 1 and 200 lines.");
  const rows = [];
  let previous = null;
  for (const l of body.lines.map(cleanLine)) {
    if (l.kind === "deposit" || l.kind === "basket_discount") continue;
    if (l.kind === "discount") {
      if (previous) previous.paid_cents = Math.max(0, previous.paid_cents - Math.abs(Math.round(l.price * 100)));
      continue;
    }
    const c = classify(l);
    previous = {
      id: crypto.randomUUID(), item_key: c.key, name: c.name, raw: l.raw, category: c.category, place: c.place,
      qty: l.qty, amount: l.amount, unit: l.unit, paid_cents: Math.round(l.price * 100),
    };
    rows.push(previous);
  }
  if (!rows.length) throw new HttpError(400, "There are no items on this receipt.");
  const total = num(body.total);
  return { shop, day, rows, total, sumOk: sumCheck(body.lines.map(cleanLine), total).sumOk };
}
