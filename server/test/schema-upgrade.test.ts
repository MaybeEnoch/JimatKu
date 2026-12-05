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

// A receipt saved before schema v4 has no line items: startup gives it one.
it("upgrades a v3 receipt to one line item", async () => {
  const { db, initSchema } = await import("../src/db/index.js");
  const { id } = db
    .prepare(
      "INSERT INTO receipts (user_id, merchant, amount_sen, receipt_date, category, patient, confidence) VALUES (1, 'Klinik Lama', 25000, '2026-11-01', 'medical', 'Aina Rahman', 0.9) RETURNING id"
    )
    .get() as { id: number };

  initSchema();
  initSchema(); // idempotent

  expect(db.prepare("SELECT description, amount_sen, category, confidence FROM receipt_items WHERE receipt_id = ?").all(id)).toEqual([
    { description: "Klinik Lama", amount_sen: 25000, category: "medical", confidence: 0.9 },
  ]);
});
