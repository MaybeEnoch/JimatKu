import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { runMigrations } from "../src/db/migrations.js";
import { seedIfEmptyDb } from "../src/db/seed.js";

it.each(["fresh", "main", "LYF", "rounding-first", "repair-as-11"])("keeps both branches' changes when upgrading a %s database", (branch) => {
  const db = new Database(":memory:");
  try {
    runMigrations(db);
    seedIfEmptyDb(db);
    const receiptId = db.prepare("INSERT INTO receipts (user_id, merchant_name, total_sen) VALUES (1, 'Keep this receipt', 1234)").run().lastInsertRowid;
    db.prepare("INSERT INTO claims (user_id, receipt_id, channel, period_key, pool_key, amount_sen) VALUES (1, ?, 'company', '2026', 'dental', 1234)").run(receiptId);
    if (branch === "main") {
      db.prepare("DELETE FROM schema_version WHERE version >= 8").run();
      const row = db.prepare("SELECT id, config_json FROM policy_versions WHERE kind = 'insurance' AND status = 'active'").get() as { id: number; config_json: string };
      const config = JSON.parse(row.config_json);
      config.benefits.find((b: { id: string }) => b.id === "outpatient_cancer").requires = { seriousDisease: true };
      db.prepare("UPDATE policy_versions SET config_json = ? WHERE id = ?").run(JSON.stringify(config), row.id);
    } else if (branch === "rounding-first") {
      // A database that ran the rounding migration as version 9, then 10: no 'later' column.
      db.exec("ALTER TABLE audit_findings DROP COLUMN later; DELETE FROM schema_version WHERE version > 10;");
    } else if (branch === "repair-as-11") {
      // A database that ran the 'later' repair as version 11: no profiles column.
      db.exec("ALTER TABLE users DROP COLUMN is_demo; DELETE FROM schema_version WHERE version > 11;");
    } else if (branch === "LYF") {
      db.exec(`
        DROP TABLE claim_pack_items; DROP TABLE claim_packs; DROP TABLE audit_findings;
        DROP TABLE lesson_progress; DROP TABLE ea_records;
        DROP TABLE goals; DROP TABLE budgets; DROP TABLE import_batches;
        DROP INDEX receipts_user_category_date_idx;
        ALTER TABLE receipts DROP COLUMN spending_category;
        ALTER TABLE users DROP COLUMN language;
        ALTER TABLE users DROP COLUMN tax_year;
        DELETE FROM schema_version WHERE version > 5;
      `);
    }
    runMigrations(db);
    runMigrations(db);
    expect(db.prepare("SELECT MAX(version) AS v FROM schema_version").get()).toEqual({ v: 14 });
    for (const table of ["ea_records", "lesson_progress", "audit_findings", "claim_packs", "claim_pack_items", "import_batches", "budgets", "goals"]) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toBeTruthy();
    }
    expect(db.prepare("SELECT is_demo FROM users WHERE id = 1").get()).toBeTruthy();
    expect(db.prepare("SELECT language, tax_year FROM users WHERE id = 1").get()).toEqual({ language: "en", tax_year: 2026 });
    expect(db.prepare("SELECT later FROM audit_findings LIMIT 1").get()).toBeUndefined(); // table exists, empty
    expect(db.prepare("SELECT spending_category, total_sen FROM receipts WHERE id = ?").get(receiptId)).toEqual({ spending_category: null, total_sen: 1234 });
    expect(db.prepare("SELECT amount_sen, status FROM claims WHERE receipt_id = ?").get(receiptId)).toEqual({ amount_sen: 1234, status: "pending" });
    const active = db.prepare("SELECT config_json FROM policy_versions WHERE kind = 'insurance' AND status = 'active'").get() as { config_json: string };
    expect(JSON.parse(active.config_json).benefits.find((b: { id: string }) => b.id === "outpatient_cancer").requires).toEqual({ cancerTreatment: true });
  } finally {
    db.close();
  }
});
