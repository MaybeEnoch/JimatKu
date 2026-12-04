import { rmSync } from "node:fs";
import { DB_PATH, initSchema, db } from "../db/index.js";
import { seedIfEmpty } from "../db/seed.js";

// Wipe receipts/claims and re-seed the profile + rule tables from scratch.
db.close();
rmSync(DB_PATH, { force: true });
for (const suffix of ["-wal", "-shm"]) {
  rmSync(`${DB_PATH}${suffix}`, { force: true });
}

// Re-open (import side effects created the first handle; this is the fresh one)
const { db: freshDb } = await import("../db/index.js");
void freshDb;
initSchema();
seedIfEmpty();
console.log(`Database reset: ${DB_PATH}`);
