// Pure rules: the stock estimate, eat first, running low, cheapest shop, the receipt sum. No page, no network.
// The browser does this work so the Worker does not have to; the Worker and the tests import parts of it too.

export function normName(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^\p{L}\p{N}.,]+/gu, " ").replace(/[.,](?!\d)/g, " ").replace(/\s+/g, " ").trim();
}

const DAY = 864e5;
const dayMs = (d) => Date.parse(d.slice(0, 10) + "T00:00:00Z");
export const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / DAY);
export const addDays = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ---- How long things last ----
export const MAX_UNITS = 4; // expected life is capped at this many units' worth

// One observation per purchase: days from that purchase to the "finished" tap, divided by the units bought.
export function observations(buys, finishedAts) {
  const byBuy = new Map();
  for (const at of [...finishedAts].sort()) {
    let buy = null;
    for (const b of buys) if (b.d <= at.slice(0, 10)) buy = b;
    if (!buy) continue;
    const days = daysBetween(buy.d, at);
    if (days >= 1) byBuy.set(buy.d, days / Math.max(1, buy.q));
  }
  return [...byBuy.values()];
}

// Days per unit: learned from the last three observations, else the starter guess.
export function daysPerUnit(guess, buys, finishedAts) {
  const obs = observations(buys, finishedAts).slice(-3);
  if (!obs.length) return { dpu: guess, learned: 0 };
  const dpu = obs.length === 1 ? (obs[0] + guess) / 2 : median(obs);
  return { dpu: Math.round(dpu * 10) / 10, learned: obs.length };
}

// ---- Stock ----
// Under 60% of its life an item is good, under 100% use soon, under 160% probably finished, beyond that finished.
export function statusOf(item, mark, today) {
  const last = item.buys[item.buys.length - 1];
  const sinceBuy = daysBetween(last.d, today);
  let age = sinceBuy;
  // A mark counts only until the item is bought again.
  if (mark && mark.at.slice(0, 10) >= last.d) {
    if (mark.state === "finished") return { st: "gone", left: 0, sinceBuy, marked: "finished" };
    age = Math.round(daysBetween(mark.at, today) + item.life * 0.3); // "still have it"
  }
  const r = age / item.life;
  const st = r < 0.6 ? "good" : r < 1 ? "soon" : r < 1.6 ? "maybe" : "gone";
  return { st, left: Math.max(0, Math.round(item.life - age)), sinceBuy, marked: null };
}

function baseFor(key, category, place, catalog) {
  const cat = catalog.categories[category] || catalog.categories.other;
  const frozen = key.startsWith("frozen_") ? key.slice(7) : null;
  const hit = catalog.items.find((i) => i.key === key) || catalog.items.find((i) => i.key === frozen);
  let days = hit ? hit.days : cat.days || 30;
  if (place === "freezer" && (!hit || hit.place !== "freezer")) days = Math.max(90, days);
  return { days, pic: hit ? hit.pic : cat.pic };
}

// state (from /api/state) + catalog -> every food and household item ever bought, with its estimate.
export function buildItems(state, catalog) {
  const byKey = new Map();
  for (const p of [...state.purchases].sort((a, b) => (a.d < b.d ? -1 : 1))) {
    if (!p.k) continue;
    let item = byKey.get(p.k);
    if (!item) byKey.set(p.k, (item = { key: p.k, buys: [] }));
    Object.assign(item, { name: p.n, category: p.c, place: p.z });
    const sameDay = item.buys[item.buys.length - 1];
    const q = p.u === "piece" ? p.q : 1;
    if (sameDay && sameDay.d === p.d) sameDay.q += q;
    else item.buys.push({ d: p.d, q, s: p.s });
  }
  const moved = new Map(state.places.map((p) => [p.k, p.z]));
  const marks = [...state.marks].sort((a, b) => (a.at < b.at ? -1 : 1));
  return [...byKey.values()].map((item) => {
    item.place = moved.get(item.key) || item.place;
    const base = baseFor(item.key, item.category, item.place, catalog);
    const mine = marks.filter((m) => m.k === item.key);
    const { dpu, learned } = daysPerUnit(base.days, item.buys, mine.filter((m) => m.state === "finished").map((m) => m.at));
    const units = Math.min(MAX_UNITS, Math.max(1, item.buys[item.buys.length - 1].q));
    Object.assign(item, { pic: base.pic, days: base.days, dpu, learned, life: Math.max(1, Math.round(dpu * units)) });
    item.mark = mine[mine.length - 1] || null;
    item.status = statusOf(item, item.mark, state.today);
    return item;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export const inHouse = (items) => items.filter((i) => i.status.st !== "gone");

// Food that is still around and has a week or less left, soonest first.
export const EAT_FIRST_DAYS = 7;
export function eatFirst(items) {
  return inHouse(items)
    .filter((i) => (i.place === "fridge" || i.place === "cupboard") && i.status.st !== "maybe" && i.status.left <= EAT_FIRST_DAYS)
    .sort((a, b) => a.status.left - b.status.left || a.name.localeCompare(b.name));
}
export const isUrgent = (item) => (item.place === "fridge" || item.place === "cupboard") && item.status.st !== "maybe" && (item.status.left <= 2 || (item.status.st === "soon" && item.status.left <= EAT_FIRST_DAYS));

// Things to think about buying: marked finished, probably finished, or a long-life thing nearly used up.
export function runningLow(items) {
  return items.filter((i) => {
    const s = i.status;
    if (s.marked === "finished") return s.sinceBuy <= 60;
    if (s.st === "maybe") return true;
    if (s.st === "soon") return i.place === "household" || i.life >= 30;
    return s.st === "gone" && i.buys.length >= 3 && s.sinceBuy <= 90;
  });
}

// ---- Cheapest shop ----
export const RECENT_DAYS = 90;

// The price of one purchase per comparable unit: per kg or per litre when sold by weight or volume, else per piece.
export function unitPrice(p) {
  if (!(p.p > 0)) return null;
  const q = p.q > 0 ? p.q : 1;
  if (p.u === "kg" || p.u === "l") return p.a > 0 ? { unit: p.u, price: p.p / (p.a * q) } : null;
  return { unit: "piece", price: p.p / q };
}

// The last price at each shop, for one unit of measure. Returns rows cheapest first.
function lastPerShop(purchases) {
  const last = new Map(); // shop -> newest comparable buy
  for (const p of [...purchases].sort((a, b) => (a.d < b.d ? -1 : 1))) {
    const up = unitPrice(p);
    const shop = normName(p.s);
    if (up && shop) last.set(shop, { shop: p.s, price: up.price, unit: up.unit, date: p.d, paid: p.p });
  }
  const units = new Map();
  for (const row of last.values()) units.set(row.unit, [...(units.get(row.unit) || []), row]);
  const newest = (rows) => rows.reduce((m, r) => (r.date > m ? r.date : m), "");
  const best = [...units.values()].sort((a, b) => b.length - a.length || (newest(a) < newest(b) ? 1 : -1))[0];
  return best ? best.sort((a, b) => a.price - b.price || a.shop.localeCompare(b.shop)) : [];
}

// {mode: "cheapest" | "last", rows} or null. Recent prices first; older ones only when recent ones cannot compare.
export function cheapest(purchases, today) {
  const since = addDays(today, -RECENT_DAYS);
  const recent = lastPerShop(purchases.filter((p) => p.d >= since));
  if (recent.length > 1) return { mode: "cheapest", rows: recent };
  const all = lastPerShop(purchases);
  if (all.length > 1) return { mode: "cheapest", rows: all };
  if (!all.length) return null;
  return { mode: "last", rows: all };
}

// A shopping row's purchases: by the item key it carries, else by exactly the same name. Nothing looser.
export function historyFor(row, purchases) {
  const name = normName(row.name);
  return purchases.filter((p) => (row.k && p.k === row.k) || normName(p.n) === name);
}

// Open shopping rows -> [{shop, rows, about}], the shop with most items first, and a last group with shop null.
export function groupByShop(rows) {
  const groups = new Map();
  const none = { shop: null, rows: [], about: 0 };
  for (const row of rows) {
    if (!row.cheap) {
      none.rows.push(row);
      continue;
    }
    const best = row.cheap.rows[0];
    const key = normName(best.shop);
    const g = groups.get(key) || { shop: best.shop, rows: [], about: 0 };
    g.rows.push(row);
    g.about += best.paid;
    groups.set(key, g);
  }
  const out = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || a.shop.localeCompare(b.shop));
  return none.rows.length ? [...out, none] : out;
}

// ---- Receipt sum ----
export function sumCheck(lines, total) {
  const sum = lines.reduce((a, l) => a + Math.round((Number(l.price) || 0) * 100), 0);
  const known = typeof total === "number" && Number.isFinite(total);
  return { linesSum: sum / 100, sumOk: known && Math.abs(sum - Math.round(total * 100)) <= 2 };
}
