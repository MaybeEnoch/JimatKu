import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.JIMATKU_DB_DIR
  ? path.resolve(process.env.JIMATKU_DB_DIR)
  : path.resolve(__dirname, "../../data");
mkdirSync(dataDir, { recursive: true });

export const DB_PATH = path.join(dataDir, "jimatku.sqlite");

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      employer TEXT NOT NULL,
      insurance_plan TEXT NOT NULL,
      family_members TEXT NOT NULL DEFAULT '[]'
    );

    -- Annual company benefit allocations (sen). One row per employer/category/period.
    CREATE TABLE IF NOT EXISTS benefits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employer TEXT NOT NULL,
      category TEXT NOT NULL,
      annual_limit_sen INTEGER NOT NULL,
      reset_month INTEGER NOT NULL,
      period INTEGER NOT NULL,
      deadline TEXT NOT NULL,
      UNIQUE (employer, category, period)
    );

    CREATE TABLE IF NOT EXISTS insurance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan TEXT NOT NULL,
      category TEXT NOT NULL,
      covered INTEGER NOT NULL,
      annual_limit_sen INTEGER NOT NULL,
      exclusion_notes TEXT NOT NULL,
      UNIQUE (plan, category)
    );

    -- LHDN relief rules. Categories sharing a limit_group consume one shared cap.
    CREATE TABLE IF NOT EXISTS relief_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      lhdn_section TEXT NOT NULL,
      limit_group TEXT NOT NULL,
      relief_limit_sen INTEGER NOT NULL,
      sublimit_sen INTEGER,
      eligibility_notes TEXT NOT NULL,
      period INTEGER NOT NULL,
      UNIQUE (category, period)
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      merchant TEXT NOT NULL,
      amount_sen INTEGER NOT NULL,
      receipt_date TEXT NOT NULL,
      category TEXT NOT NULL,
      patient TEXT NOT NULL,
      image_path TEXT,
      image_mimetype TEXT,
      confidence REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- One active claim per receipt/channel: the latest row per (receipt, channel).
    -- Submitted/paid rows are financial history and are never mutated by rechecks;
    -- a recheck replaces only the current active row.
    CREATE TABLE IF NOT EXISTS claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK (channel IN ('company','insurance','tax')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','paid','rejected')),
      amount_sen INTEGER NOT NULL,
      category TEXT NOT NULL,
      period INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_claims_active ON claims (receipt_id, channel, is_active);

    -- Persisted check output: opening history shows saved results without re-running rules.
    CREATE TABLE IF NOT EXISTS receipt_checks (
      receipt_id INTEGER PRIMARY KEY REFERENCES receipts(id) ON DELETE CASCADE,
      out_of_pocket_sen INTEGER NOT NULL,
      results_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
