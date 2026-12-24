// All database work. Worker CPU time is scarce on the free plan, so the lists are turned into JSON by the
// database, and writes with many rows go in as one statement through json_each.

const list = (select) => `(SELECT json_group_array(json(o)) FROM (${select}))`;
export const HISTORY_DAYS = 400;
export const MAX_PURCHASES = 4000;

export async function stateJson(env, since) {
  const sql = `SELECT
    ${list(`SELECT json_object('id', id, 'shop', shop, 'day', day, 'total', total_cents, 'currency', currency, 'sumOk', sum_ok, 'demo', demo) AS o FROM receipts WHERE day >= ?1 ORDER BY day DESC, created_at DESC LIMIT 500`)} AS receipts,
    ${list(`SELECT json_object('r', receipt_id, 'k', item_key, 'n', name, 'c', category, 'z', place, 'q', qty, 'a', amount, 'u', unit, 'p', paid_cents, 'd', day, 's', shop) AS o FROM purchases WHERE day >= ?1 ORDER BY day DESC LIMIT ${MAX_PURCHASES}`)} AS purchases,
    ${list(`SELECT json_object('id', id, 'k', item_key, 'state', state, 'at', at) AS o FROM marks WHERE at >= ?1 ORDER BY at DESC LIMIT 2000`)} AS marks,
    ${list(`SELECT json_object('k', item_key, 'z', place) AS o FROM places`)} AS places,
    ${list(`SELECT json_object('id', id, 'name', name, 'k', item_key, 'done', done, 'addedAt', added_at, 'receipt', receipt_id) AS o FROM shopping WHERE done = 0 OR done_at >= datetime('now', '-2 days') ORDER BY done, added_at LIMIT 300`)} AS shopping,
    (SELECT v FROM kv WHERE k = 'meals') AS meals`;
  const r = await env.DB.prepare(sql).bind(since).first();
  return `"receipts":${r.receipts},"purchases":${r.purchases},"marks":${r.marks},"places":${r.places},"shopping":${r.shopping},"meals":${r.meals || "null"}`;
}

export async function sameReceipt(env, shop, day, totalCents) {
  if (totalCents === null) return false;
  return !!(await env.DB.prepare("SELECT 1 FROM receipts WHERE lower(shop) = lower(?1) AND day = ?2 AND total_cents = ?3 LIMIT 1")
    .bind(shop, day, totalCents).first());
}

export async function openShopping(env) {
  return (await env.DB.prepare("SELECT id, name, item_key AS k FROM shopping WHERE done = 0").all()).results;
}

export async function saveReceipt(env, receipt, rows, tickIds) {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO receipts (id, shop, day, total_cents, currency, sum_ok, demo, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
      .bind(receipt.id, receipt.shop, receipt.day, receipt.totalCents, receipt.currency, receipt.sumOk ? 1 : 0, receipt.demo ? 1 : 0, now),
    env.DB.prepare(`INSERT INTO purchases (id, receipt_id, item_key, name, raw, category, place, qty, amount, unit, paid_cents, day, shop)
      SELECT value->>'id', ?1, value->>'item_key', value->>'name', value->>'raw', value->>'category', value->>'place', value->>'qty', value->>'amount',
             value->>'unit', value->>'paid_cents', ?2, ?3 FROM json_each(?4)`)
      .bind(receipt.id, receipt.day, receipt.shop, JSON.stringify(rows)),
    // A newly bought item is where the receipt says, so an older "moved to" note no longer applies.
    env.DB.prepare("DELETE FROM places WHERE item_key IN (SELECT value->>'item_key' FROM json_each(?1))").bind(JSON.stringify(rows)),
    env.DB.prepare("UPDATE shopping SET done = 1, done_at = datetime('now'), receipt_id = ?1 WHERE id IN (SELECT value FROM json_each(?2))")
      .bind(receipt.id, JSON.stringify(tickIds)),
  ]);
}

export async function deleteReceipt(env, id) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM purchases WHERE receipt_id = ?1").bind(id),
    env.DB.prepare("DELETE FROM receipts WHERE id = ?1").bind(id),
    env.DB.prepare("UPDATE shopping SET done = 0, done_at = NULL, receipt_id = NULL WHERE receipt_id = ?1").bind(id),
  ]);
}

export const addMark = (env, key, state, id = crypto.randomUUID(), at = new Date().toISOString()) =>
  env.DB.prepare("INSERT INTO marks (id, item_key, state, at) VALUES (?1, ?2, ?3, ?4)").bind(id, key, state, at).run();
export const removeMark = (env, id) => env.DB.prepare("DELETE FROM marks WHERE id = ?1").bind(id).run();
export const setPlace = (env, key, place) =>
  env.DB.prepare("INSERT INTO places (item_key, place) VALUES (?1, ?2) ON CONFLICT (item_key) DO UPDATE SET place = ?2").bind(key, place).run();

// Adding something that is already open on the list does nothing.
export const addShopping = (env, name, key) =>
  env.DB.prepare(`INSERT INTO shopping (id, name, item_key, added_at) SELECT ?1, ?2, ?3, ?4
    WHERE NOT EXISTS (SELECT 1 FROM shopping WHERE done = 0 AND (lower(name) = lower(?2) OR (?3 IS NOT NULL AND item_key = ?3)))`)
    .bind(crypto.randomUUID(), name, key, new Date().toISOString()).run();
export const tickShopping = (env, id, done) =>
  env.DB.prepare("UPDATE shopping SET done = ?2, done_at = CASE WHEN ?2 = 1 THEN datetime('now') END, receipt_id = NULL WHERE id = ?1").bind(id, done ? 1 : 0).run();
export const removeShopping = (env, id) => env.DB.prepare("DELETE FROM shopping WHERE id = ?1").bind(id).run();

export const setMeals = (env, value) =>
  env.DB.prepare("INSERT INTO kv (k, v) VALUES ('meals', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1").bind(JSON.stringify(value)).run();
