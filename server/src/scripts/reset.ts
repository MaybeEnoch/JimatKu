import { rmSync } from "node:fs";
import { DB_PATH, db, initSchema } from "../db/index.js";
import { seedIfEmpty } from "../db/seed.js";

/**
 * Reset to a clean demo state. Wipes all rows (including the seeded profile
 * and rules) and re-seeds. The API server must be stopped first — this script
 * opens the same database file and drops/recreates the tables in a
 * transaction on the live connection.
 */
const reset = db.transaction(() => {
  db.exec(`
    DELETE FROM claims;
    DELETE FROM receipt_checks;
    DELETE FROM receipts;
    DELETE FROM relief_rules;
    DELETE FROM insurance;
    DELETE FROM benefits;
    DELETE FROM users;
    DELETE FROM sqlite_sequence WHERE name IN ('users','benefits','insurance','relief_rules','receipts','claims');
  `);
});

try {
  reset();
  initSchema();
  seedIfEmpty();
  console.log(`Database reset and re-seeded: ${DB_PATH}`);
} finally {
  db.close();
}
