import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { companyPolicySchema, insurancePolicySchema } from "../config/policySchemas.js";
import type { CompanyPolicy, InsurancePolicy } from "../config/policyTypes.js";

export const DEFAULT_USER_ID = 1;

function loadDefaultCompanyPolicy(): CompanyPolicy {
  const raw = JSON.parse(readFileSync(new URL("../config/defaults/acme-company-policy.json", import.meta.url), "utf8"));
  return companyPolicySchema.parse(raw) as CompanyPolicy;
}

function loadDefaultInsurancePolicy(): InsurancePolicy {
  const raw = JSON.parse(readFileSync(new URL("../config/defaults/myhealth-plus-policy.json", import.meta.url), "utf8"));
  return insurancePolicySchema.parse(raw) as InsurancePolicy;
}

/**
 * Seed demo data (Aina + family + active policy version 1 for company and insurance)
 * inside one transaction when `users` is empty.
 */
export function seedIfEmptyDb(db: Database.Database): void {
  const userCount = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  if (userCount > 0) return;

  const seed = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, name, employer_name, employment_type, employment_start_date, est_annual_chargeable_income_sen, tax_resident)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(DEFAULT_USER_ID, "Aina Rahman", "Acme Sdn Bhd", "permanent_confirmed", "2021-04-01", 8500000, 1);

    const insertMember = db.prepare(
      `INSERT INTO family_members (user_id, name, relationship, dob, is_disabled, is_studying, aliases)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertMember.run(DEFAULT_USER_ID, "Aina Rahman", "self", "1992-05-14", 0, 0, JSON.stringify(["AINA BINTI RAHMAN", "AINA RAHMAN"]));
    insertMember.run(DEFAULT_USER_ID, "Hakim Ismail", "spouse", "1990-03-02", 0, 0, JSON.stringify(["HAKIM BIN ISMAIL"]));
    insertMember.run(DEFAULT_USER_ID, "Danish", "child", "2018-08-09", 0, 0, JSON.stringify(["DANISH BIN HAKIM"]));
    insertMember.run(DEFAULT_USER_ID, "Farah", "child", "2022-02-22", 0, 0, JSON.stringify(["FARAH BINTI HAKIM"]));
    insertMember.run(DEFAULT_USER_ID, "Rohani Abdullah", "parent", "1960-07-11", 0, 0, JSON.stringify(["ROHANI BINTI ABDULLAH"]));

    const company = loadDefaultCompanyPolicy();
    const insurance = loadDefaultInsurancePolicy();

    const insertVersion = db.prepare(
      `INSERT INTO policy_versions (user_id, kind, version, status, config_json, source, document_ids, activated_at)
       VALUES (?, ?, 1, 'active', ?, 'seed', '[]', datetime('now'))`
    );
    insertVersion.run(DEFAULT_USER_ID, "company", JSON.stringify(company));
    insertVersion.run(DEFAULT_USER_ID, "insurance", JSON.stringify(insurance));
  });

  seed();
  console.log("Seeded demo data (Aina / Acme Sdn Bhd / MyHealth Plus).");
}
