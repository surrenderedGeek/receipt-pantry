-- Safe to run again: everything is "IF NOT EXISTS".
-- Money is kept in cents. Receipt photos are never stored.
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL, day TEXT NOT NULL, total_cents INTEGER,
  currency TEXT NOT NULL, sum_ok INTEGER NOT NULL, demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
-- One row per bought thing. item_key is NULL for things that are not food or household goods.
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY, receipt_id TEXT NOT NULL, item_key TEXT, name TEXT NOT NULL, raw TEXT NOT NULL,
  category TEXT NOT NULL, place TEXT NOT NULL, qty REAL NOT NULL, amount REAL, unit TEXT NOT NULL,
  paid_cents INTEGER NOT NULL, day TEXT NOT NULL, shop TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS purchases_day ON purchases (day);
-- "finished" and "have" (still have it) marks. Kept as history; learned days per unit come from "finished".
CREATE TABLE IF NOT EXISTS marks (id TEXT PRIMARY KEY, item_key TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS marks_at ON marks (at);
-- Where the household keeps an item, when that differs from the last receipt.
CREATE TABLE IF NOT EXISTS places (item_key TEXT PRIMARY KEY, place TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shopping (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, item_key TEXT, done INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL, done_at TEXT, receipt_id TEXT);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_fail (who TEXT NOT NULL, at INTEGER NOT NULL);
