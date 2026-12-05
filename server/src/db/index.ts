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

export const SCHEMA_VERSION = 4;

function tableNames(): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  ).map((r) => r.name);
}

/**
 * Old (schema v1, commit ebc6d28 and earlier) databases lack amount_sen /
 * period / is_active columns and the receipt_checks table, and CREATE TABLE
 * IF NOT EXISTS cannot upgrade them. Rather than risky in-place migration of
 * demo data, v1 databases are archived to <db>-v1-backup.sqlite (renamed
 * tables) and a fresh schema+seed is created. A clean, documented recreation
 * path is acceptable for a demo product; silent startup data erasure is not.
 */
function archiveV1Schema(): void {
  const names = tableNames();
  if (!names.includes("claims")) return;
  const claimsCols = (
    db.prepare("PRAGMA table_info(claims)").all() as { name: string }[]
  ).map((c) => c.name);
  if (claimsCols.includes("is_active")) return; // already current

  const backupPath = DB_PATH.replace(/\.sqlite$/, "-v1-backup.sqlite");
  console.warn(
    `Old database schema (v1) detected. Archiving existing data to ${backupPath} and starting fresh.`
  );
  const archive = new Database(backupPath);
  const TABLES = ["users", "benefits", "insurance", "relief_rules", "receipts", "claims"];
  try {
    const migrate = archive.transaction(() => {
      for (const t of TABLES) {
        if (!names.includes(t)) continue;
        archive.exec(`DROP TABLE IF EXISTS ${t}_v1`);
        const rows = db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
        if (rows.length === 0) {
          archive.exec(`CREATE TABLE ${t}_v1 (archived_empty INTEGER DEFAULT 0)`);
          continue;
        }
        const cols = Object.keys(rows[0]);
        const colDefs = cols.map((c) => `"${c}"`).join(", ");
        archive.exec(`CREATE TABLE ${t}_v1 (${colDefs})`);
        const placeholders = cols.map(() => "?").join(", ");
        const insert = archive.prepare(`INSERT INTO ${t}_v1 (${colDefs}) VALUES (${placeholders})`);
        for (const row of rows) insert.run(...cols.map((c) => row[c]));
      }
    });
    migrate();
  } finally {
    archive.close();
  }

  // Replace old tables in the live DB so initSchema recreates current versions.
  const drop = db.transaction(() => {
    for (const t of [...TABLES].reverse()) {
      if (names.includes(t)) db.exec(`DROP TABLE IF EXISTS ${t}`);
    }
    if (names.includes("receipt_checks")) db.exec("DROP TABLE IF EXISTS receipt_checks");
  });
  drop();
}

/**
 * Schema v2 → v3: relief sub-limits and the vaccination category. A v2
 * database keeps its data; only the rule table gains the column and rows
 * that seed.ts would have created (same demo values).
 */
function upgradeV2ReliefRules(): void {
  const cols = (db.prepare("PRAGMA table_info(relief_rules)").all() as { name: string }[]).map((c) => c.name);
  if (cols.includes("sublimit_sen")) return;
  db.transaction(() => {
    db.exec("ALTER TABLE relief_rules ADD COLUMN sublimit_sen INTEGER");
    db.exec("UPDATE relief_rules SET sublimit_sen = 100000 WHERE category = 'dental'");
    db.exec(`
      INSERT OR IGNORE INTO relief_rules
        (category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen, eligibility_notes, period)
      SELECT 'vaccination', lhdn_section, limit_group, relief_limit_sen, NULL, eligibility_notes, period
      FROM relief_rules WHERE category = 'medical'
    `);
  })();
  console.log("Upgraded database to schema v3 (relief sub-limits, vaccination).");
}

export function initSchema(): void {
  archiveV1Schema();
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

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

    -- Insurance plan coverage (sen). period-scoped annual limits.
    CREATE TABLE IF NOT EXISTS insurance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan TEXT NOT NULL,
      category TEXT NOT NULL,
      covered INTEGER NOT NULL,
      annual_limit_sen INTEGER NOT NULL,
      exclusion_notes TEXT NOT NULL,
      period INTEGER NOT NULL,
      UNIQUE (plan, category, period)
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

    -- One active claim per receipt/channel: enforced by partial unique index.
    -- submitted/paid rows are financial history and are never mutated by
    -- rechecks; a recheck replaces only the current active row.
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
    -- One active claim per receipt, channel AND category group (schema v4:
    -- a receipt's line items can span several categories).
    DROP INDEX IF EXISTS idx_claims_active;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_active_category
      ON claims (receipt_id, channel, category) WHERE is_active = 1;

    -- Line items (schema v4). Every receipt has at least one; the check runs
    -- the waterfall once per category group.
    CREATE TABLE IF NOT EXISTS receipt_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      description TEXT NOT NULL,
      amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
      category TEXT NOT NULL,
      confidence REAL
    );
    CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON receipt_items (receipt_id, position);

    -- Persisted check output: opening history shows saved results without re-running rules.
    CREATE TABLE IF NOT EXISTS receipt_checks (
      receipt_id INTEGER PRIMARY KEY REFERENCES receipts(id) ON DELETE CASCADE,
      out_of_pocket_sen INTEGER NOT NULL,
      results_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  upgradeV2ReliefRules();
  // Schema v3 → v4: a receipt without line items becomes a one-line receipt.
  // Idempotent: every receipt written since v4 already has its items.
  db.exec(`
    INSERT INTO receipt_items (receipt_id, position, description, amount_sen, category, confidence)
    SELECT r.id, 0, r.merchant, r.amount_sen, r.category, r.confidence FROM receipts r
    WHERE NOT EXISTS (SELECT 1 FROM receipt_items i WHERE i.receipt_id = r.id)
  `);
  db.prepare(
    "INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(String(SCHEMA_VERSION));
}
