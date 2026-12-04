import { db } from "./index.js";

export const DEFAULT_USER_ID = 1;

/**
 * Seed the demo data: Aina, her employer's benefits, her insurance plan,
 * and a simplified LHDN relief table. Runs only when the DB is empty.
 */
export function seedIfEmpty(): void {
  const userCount = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  if (userCount > 0) return;

  const seed = db.transaction(() => {
    db.prepare(
      "INSERT INTO users (name, employer, insurance_plan, family_members) VALUES (?, ?, ?, ?)"
    ).run("Aina Rahman", "Acme Sdn Bhd", "MyHealth Plus", '["Aina Rahman","Danish (son)","Farah (daughter)"]');

    const benefits: [string, number, number, string][] = [
      ["dental", 300, 1, "2026-12-31"],
      ["medical", 800, 1, "2026-12-31"],
      ["optical", 300, 1, "2026-12-31"],
      ["wellness", 500, 1, "2026-12-31"],
    ];
    const insertBenefit = db.prepare(
      "INSERT INTO benefits (employer, category, annual_limit, reset_month, deadline) VALUES (?, ?, ?, ?, ?)"
    );
    for (const [category, limit, resetMonth, deadline] of benefits) {
      insertBenefit.run("Acme Sdn Bhd", category, limit, resetMonth, deadline);
    }

    const insurance: [string, number, string][] = [
      ["hospitalisation", 100000, ""],
      ["surgery", 100000, ""],
      ["medical", 5000, "Outpatient capped at RM5,000/yr"],
      ["dental", 0, "Routine dental excluded; accident-related dental covered"],
      ["optical", 0, "Optical not covered"],
    ];
    const insertInsurance = db.prepare(
      "INSERT INTO insurance (plan, category, covered, annual_limit, exclusion_notes) VALUES (?, ?, ?, ?, ?)"
    );
    for (const [category, limit, notes] of insurance) {
      insertInsurance.run("MyHealth Plus", category, limit > 0 ? 1 : 0, limit, notes);
    }

    const relief: [string, string, number, string][] = [
      ["medical", "Section 45(3)(a)", 9000, "Medical expenses for self, spouse or children"],
      ["dental", "Section 45(3)(a)", 9000, "Dental treatment counts within the medical relief limit"],
      ["optical", "Section 45(3)(n)", 2750, "Purchase of corrective lenses, contact lenses, spectacles"],
      ["wellness", "Section 45(3)(m)", 1000, "Medical check-up (full) max RM1,000 within combined RM1,000 limit"],
    ];
    const insertRelief = db.prepare(
      "INSERT INTO relief_rules (category, lhdn_section, relief_limit, eligibility_notes) VALUES (?, ?, ?, ?)"
    );
    for (const [category, section, limit, notes] of relief) {
      insertRelief.run(category, section, limit, notes);
    }
  });

  seed();
  console.log("Seeded demo data (Aina / Acme Sdn Bhd / MyHealth Plus).");
}
