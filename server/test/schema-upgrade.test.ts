import { expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A database created by schema v2 (no sublimit_sen, no vaccination row) must
// upgrade in place on startup, keeping its existing data.
it("upgrades a v2 database to v3 without losing data", async () => {
  process.env.JIMATKU_DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jimatku-upgrade-"));
  const { db, initSchema } = await import("../src/db/index.js");
  const { seedIfEmpty } = await import("../src/db/seed.js");
  initSchema();
  seedIfEmpty();

  // Turn it back into a v2 database.
  db.exec("DELETE FROM relief_rules WHERE category = 'vaccination'");
  db.exec("ALTER TABLE relief_rules DROP COLUMN sublimit_sen");
  db.exec("UPDATE schema_meta SET value = '2' WHERE key = 'schema_version'");

  initSchema();

  const rule = (category: string) =>
    db.prepare("SELECT limit_group, sublimit_sen FROM relief_rules WHERE category = ?").get(category);
  expect(rule("dental")).toEqual({ limit_group: "medical", sublimit_sen: 100000 });
  expect(rule("vaccination")).toEqual({ limit_group: "medical", sublimit_sen: null });
  expect((db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n).toBe(1);

  initSchema(); // a second start changes nothing
  expect((db.prepare("SELECT COUNT(*) AS n FROM relief_rules").get() as { n: number }).n).toBe(5);
});
