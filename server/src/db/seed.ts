import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { companyPolicySchema, insurancePolicySchema } from "../config/policySchemas.js";
import type { CompanyPolicy, InsurancePolicy } from "../config/policyTypes.js";
import { ensureLedgerDefaults } from "../finance/defaults.js";
import { DEFAULT_USER_ID } from "../lib/userContext.js";

export { DEFAULT_USER_ID };

function loadDefaultCompanyPolicy(): CompanyPolicy {
  const raw = JSON.parse(readFileSync(new URL("../config/defaults/acme-company-policy.json", import.meta.url), "utf8"));
  return companyPolicySchema.parse(raw) as CompanyPolicy;
}

function loadDefaultInsurancePolicy(): InsurancePolicy {
  const raw = JSON.parse(readFileSync(new URL("../config/defaults/myhealth-plus-policy.json", import.meta.url), "utf8"));
  return insurancePolicySchema.parse(raw) as InsurancePolicy;
}

/**
 * Create the Demo profile (Aina + family + active company and insurance policy v1) in one
 * transaction and return its user id. Pass `id` to force a specific id (tests, first start).
 */
export function seedDemoProfile(db: Database.Database, id?: number): number {
  const company = loadDefaultCompanyPolicy();
  const insurance = loadDefaultInsurancePolicy();

  const seed = db.transaction((): number => {
    const info = db
      .prepare(
        `INSERT INTO users (id, name, employer_name, employment_type, employment_start_date, est_annual_chargeable_income_sen, tax_resident, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(id ?? null, "Aina Rahman", "Acme Sdn Bhd", "permanent_confirmed", "2021-04-01", 8500000, 1);
    const userId = Number(info.lastInsertRowid);

    const insertMember = db.prepare(
      `INSERT INTO family_members (user_id, name, relationship, dob, is_disabled, is_studying, aliases)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertMember.run(userId, "Aina Rahman", "self", "1992-05-14", 0, 0, JSON.stringify(["AINA BINTI RAHMAN", "AINA RAHMAN"]));
    insertMember.run(userId, "Hakim Ismail", "spouse", "1990-03-02", 0, 0, JSON.stringify(["HAKIM BIN ISMAIL"]));
    insertMember.run(userId, "Danish", "child", "2018-08-09", 0, 0, JSON.stringify(["DANISH BIN HAKIM"]));
    insertMember.run(userId, "Farah", "child", "2022-02-22", 0, 0, JSON.stringify(["FARAH BINTI HAKIM"]));
    insertMember.run(userId, "Rohani Abdullah", "parent", "1960-07-11", 0, 0, JSON.stringify(["ROHANI BINTI ABDULLAH"]));

    const insertVersion = db.prepare(
      `INSERT INTO policy_versions (user_id, kind, version, status, config_json, source, document_ids, activated_at)
       VALUES (?, ?, 1, 'active', ?, 'seed', '[]', datetime('now'))`
    );
    insertVersion.run(userId, "company", JSON.stringify(company));
    insertVersion.run(userId, "insurance", JSON.stringify(insurance));
    ensureLedgerDefaults(db, userId);
    return userId;
  });

  return seed();
}

/** Seed the Demo profile as user 1 when `users` is empty (tests, the reset script, a demo-only server). */
export function seedIfEmptyDb(db: Database.Database): void {
  const userCount = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  if (userCount > 0) return;
  seedDemoProfile(db, DEFAULT_USER_ID);
  console.log("Seeded demo data (Aina / Acme Sdn Bhd / MyHealth Plus).");
}
