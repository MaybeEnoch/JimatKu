import { rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

/**
 * Reset to a clean demo state: initializes/validates the schema first (works
 * on a fresh directory and upgrades/archives a v1 database), then wipes all
 * rows and re-seeds. The API server must be stopped first — this script
 * opens the same database file. Uploaded receipt images are also removed.
 *
 * The db module is re-imported in a child process boundary sense via a
 * query-string bust so a reset can be invoked repeatedly in tests; in the
 * CLI it runs once.
 */
const dbModuleUrl = pathToFileURL(path.resolve("src/db/index.js")).href;
const { DB_PATH, db, initSchema } = (await import(`${dbModuleUrl}?reset=${Date.now()}`)) as typeof import("../db/index.js");
const { seedIfEmpty } = (await import(`${pathToFileURL(path.resolve("src/db/seed.js")).href}?reset=${Date.now()}`)) as typeof import("../db/seed.js");

// Schema first: safe on fresh dirs and archives old v1 schemas.
initSchema();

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
  seedIfEmpty();
  // Remove uploaded receipt images: they belong to the wiped receipts.
  const uploads = path.join(path.dirname(DB_PATH), "uploads");
  rmSync(uploads, { recursive: true, force: true });
  console.log(`Database reset and re-seeded: ${DB_PATH}`);
} finally {
  db.close();
}
