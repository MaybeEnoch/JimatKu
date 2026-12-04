import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../data");
mkdirSync(dataDir, { recursive: true });

export const DB_PATH = path.join(dataDir, "jimatku.sqlite");

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      employer TEXT NOT NULL,
      insurance_plan TEXT NOT NULL,
      family_members TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS benefits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employer TEXT NOT NULL,
      category TEXT NOT NULL,
      annual_limit REAL NOT NULL,
      reset_month INTEGER NOT NULL,
      deadline TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS insurance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan TEXT NOT NULL,
      category TEXT NOT NULL,
      covered INTEGER NOT NULL,
      annual_limit REAL NOT NULL,
      exclusion_notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS relief_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      lhdn_section TEXT NOT NULL,
      relief_limit REAL NOT NULL,
      eligibility_notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      merchant TEXT NOT NULL,
      amount REAL NOT NULL,
      receipt_date TEXT NOT NULL,
      category TEXT NOT NULL,
      patient TEXT NOT NULL,
      image_path TEXT,
      confidence REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK (channel IN ('company','insurance','tax')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','paid','rejected')),
      amount REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
