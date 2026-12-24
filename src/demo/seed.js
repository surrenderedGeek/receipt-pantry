// Invented shops and purchases for demo mode, dated relative to today. Nothing here comes from a real household.
import { classify, findInCatalog } from "../catalog.js";
import { HttpError } from "../http.js";
import meals from "./meals.json" with { type: "json" };

const SHOPS = { F: "Fernleaf Market", P: "Pennybright Grocers", Q: "Quillmoor Foods" };

// [days ago, shop, [name, category, price, qty?, amount?, unit?]]
const HISTORY = [
  [46, "Q", [["Basmati rice", "grains_pasta_rice", 2.6, 1, 1, "kg"], ["Coffee", "drinks", 4.9], ["Tomatoes", "vegetables", 2.4, 1, 0.8, "kg"], ["Cheese", "dairy_eggs", 3.1, 1, 0.4, "kg"], ["Toilet paper", "household", 4.5]]],
  [39, "P", [["Milk", "dairy_eggs", 2.1, 2], ["Chicken breast", "meat_fish", 7.2, 1, 0.6, "kg"], ["Olive oil", "oils_fats", 6.4, 1, 0.75, "l"], ["Onions", "vegetables", 1.1, 1, 1, "kg"], ["Apples", "fruit", 2.8, 1, 1, "kg"]]],
  [32, "F", [["Milk", "dairy_eggs", 2.3, 2], ["Eggs", "dairy_eggs", 3.15], ["Coffee", "drinks", 4.2], ["Apples", "fruit", 2.3, 1, 1, "kg"], ["Basmati rice", "grains_pasta_rice", 3.2, 1, 1, "kg"], ["Olive oil", "oils_fats", 7.9, 1, 0.75, "l"]]],
  [25, "P", [["Milk", "dairy_eggs", 2.1, 2], ["Bananas", "fruit", 1.1, 1, 0.9, "kg"], ["Cheese", "dairy_eggs", 3.9, 1, 0.4, "kg"], ["Tomatoes", "vegetables", 2.9, 1, 0.8, "kg"], ["Onions", "vegetables", 1.0, 1, 1, "kg"], ["Pasta", "grains_pasta_rice", 1.3]]],
  [18, "F", [["Milk", "dairy_eggs", 2.3, 2], ["Chicken breast", "meat_fish", 6.6, 1, 0.6, "kg"], ["Tomatoes", "vegetables", 2.1, 1, 0.75, "kg"], ["Bananas", "fruit", 1.5, 1, 0.9, "kg"], ["Frozen peas", "frozen", 1.8], ["Laundry detergent", "household", 6.5], ["Spinach", "vegetables", 1.45]]],
  [11, "Q", [["Milk", "dairy_eggs", 2.4, 2], ["Eggs", "dairy_eggs", 3.4], ["Cheese", "dairy_eggs", 2.9, 1, 0.4, "kg"], ["Chickpeas", "canned_jarred", 0.9, 2], ["Ice cream", "frozen", 3.5], ["Basmati rice", "grains_pasta_rice", 2.45, 1, 1, "kg"], ["Carrots", "vegetables", 0.9, 1, 1, "kg"]]],
  [3, "P", [["Spinach", "vegetables", 1.6]]],
  [1, "P", [["Mushrooms", "vegetables", 1.4], ["Onions", "vegetables", 0.95, 1, 1, "kg"], ["Apples", "fruit", 2.6, 1, 1, "kg"], ["Yoghurt", "dairy_eggs", 1.5], ["Peppers", "vegetables", 2.2], ["Fish fingers", "frozen", 2.9], ["Kitchen roll", "household", 2.4], ["Orange juice", "drinks", 2.0]]],
];

// [item key, days ago it was marked finished]
const FINISHED = [["milk", 27], ["milk", 20], ["milk", 13], ["milk", 6], ["tomatoes", 20], ["tomatoes", 12], ["chicken", 36], ["chicken", 16], ["bananas", 20], ["bananas", 13], ["pasta", 2]];

const LIST = ["Milk", "Tomatoes", "Chicken", "Basmati rice", "Onions", "Coffee", "Cheese", "Apples", "Olive oil", "Birthday candles"];

export async function seedDemo(env, today) {
  const real = await env.DB.prepare("SELECT 1 FROM receipts WHERE demo = 0 LIMIT 1").first();
  if (real) throw new HttpError(409, "This database has real receipts in it, so the demo data was not loaded.");
  const ago = (n) => new Date(Date.parse(today + "T12:00:00Z") - n * 864e5).toISOString().slice(0, 10);
  const receipts = [];
  const rows = [];
  HISTORY.forEach(([days, shop, lines], i) => {
    const id = "demo-" + i;
    const total = lines.reduce((a, l) => a + Math.round(l[2] * 100), 0);
    receipts.push({ id, shop: SHOPS[shop], day: ago(days), total, at: ago(days) + "T17:00:00Z" });
    lines.forEach(([name, category, price, qty = 1, amount = null, unit = "piece"], j) => {
      const c = classify({ name, category });
      rows.push({ id: `${id}-${j}`, receipt: id, key: c.key, name: c.name, raw: name.toUpperCase(), category: c.category, place: c.place, qty, amount, unit, paid: Math.round(price * 100), day: ago(days), shop: SHOPS[shop] });
    });
  });
  const marks = FINISHED.map(([key, days], i) => ({ id: "demo-mark-" + i, key, at: ago(days) + "T18:00:00Z" }));
  const list = LIST.map((name, i) => ({ id: "demo-list-" + i, name, key: findInCatalog(name)?.key ?? null, at: `${ago(1)}T08:00:${String(i).padStart(2, "0")}Z` }));
  const run = (sql, data) => env.DB.prepare(sql).bind(JSON.stringify(data));
  await env.DB.batch([
    ...["receipts", "purchases", "marks", "places", "shopping", "kv"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    run(`INSERT INTO receipts (id, shop, day, total_cents, currency, sum_ok, demo, created_at)
         SELECT value->>'id', value->>'shop', value->>'day', value->>'total', 'EUR', 1, 1, value->>'at' FROM json_each(?1)`, receipts),
    run(`INSERT INTO purchases (id, receipt_id, item_key, name, raw, category, place, qty, amount, unit, paid_cents, day, shop)
         SELECT value->>'id', value->>'receipt', value->>'key', value->>'name', value->>'raw', value->>'category', value->>'place', value->>'qty', value->>'amount',
                value->>'unit', value->>'paid', value->>'day', value->>'shop' FROM json_each(?1)`, rows),
    run(`INSERT INTO marks (id, item_key, state, at) SELECT value->>'id', value->>'key', 'finished', value->>'at' FROM json_each(?1)`, marks),
    run(`INSERT INTO shopping (id, name, item_key, added_at) SELECT value->>'id', value->>'name', value->>'key', value->>'at' FROM json_each(?1)`, list),
    run("INSERT INTO kv (k, v) VALUES ('meals', ?1)", { at: today, demo: true, ideas: meals }),
  ]);
}
