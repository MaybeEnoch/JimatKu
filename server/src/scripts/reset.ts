import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { openDatabase, closeDatabase, db } from "../db/index.js";
import { seedIfEmptyDb } from "../db/seed.js";
import { cancelQueuedExtractions } from "../ai/extractReceipt.js";

const TABLES = [
  "recurring_rules",
  "instalment_plans",
  "transactions",
  "tx_groups",
  "currencies",
  "categories",
  "goals",
  "budgets",
  "import_batches",
  "claim_pack_items",
  "claim_packs",
  "audit_findings",
  "lesson_progress",
  "ea_records",
  "tax_relief_records",
  "claims",
  "check_results",
  "receipt_line_items",
  "receipts",
  "receipt_batches",
  "extraction_jobs",
  "policy_versions",
  "policy_documents",
  "files",
  "family_members",
  "accounts",
  "users",
];

export function resetDatabase(): void {
  // In-flight extraction work targets rows that are about to disappear; a completion
  // arriving after the reset must not be able to write into the re-seeded tables.
  // saveExtraction additionally verifies the receipt's file identity before writing.
  cancelQueuedExtractions();
  openDatabase();
  const wipe = db.transaction(() => {
    db.prepare("PRAGMA foreign_keys = OFF").run();
    for (const table of TABLES) {
      db.prepare(`DELETE FROM ${table}`).run();
    }
    db.prepare("PRAGMA foreign_keys = ON").run();
  });
  wipe();
  seedIfEmptyDb(db);
}

export function clearUploads(): void {
  if (existsSync(env.JIMATKU_UPLOAD_DIR)) {
    for (const name of readdirSync(env.JIMATKU_UPLOAD_DIR)) {
      rmSync(path.join(env.JIMATKU_UPLOAD_DIR, name), { force: true, recursive: true });
    }
  }
}

// Run directly: `npm run reset`
if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("reset.ts")) {
  resetDatabase();
  clearUploads();
  closeDatabase();
  console.log("Database reset and re-seeded; uploads cleared.");
}
