import { db } from "./index.js";

export const DEFAULT_USER_ID = 1;

/** Demo policy period: seeded rules apply to the 2026 benefit/tax year. */
export const DEMO_PERIOD = 2026;

/**
 * Seed the demo data: Aina, her employer's benefits, her insurance plan,
 * and a simplified LHDN relief table. Runs only when the DB is empty.
 *
 * All limits/rates below are DEMO VALUES, not verified policy. See docs/AGENT.md.
 */
export function seedIfEmpty(): void {
  const userCount = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  if (userCount > 0) return;

  const seed = db.transaction(() => {
    db.prepare(
      "INSERT INTO users (name, employer, insurance_plan, family_members) VALUES (?, ?, ?, ?)"
    ).run("Aina Rahman", "Acme Sdn Bhd", "MyHealth Plus", '["Aina Rahman","Danish (son)","Farah (daughter)"]');

    const benefits: [string, number, number, number, string][] = [
      ["dental", 30000, 1, DEMO_PERIOD, "2026-12-31"],
      ["medical", 80000, 1, DEMO_PERIOD, "2026-12-31"],
      ["optical", 30000, 1, DEMO_PERIOD, "2026-12-31"],
      ["wellness", 50000, 1, DEMO_PERIOD, "2026-12-31"],
    ];
    const insertBenefit = db.prepare(
      "INSERT INTO benefits (employer, category, annual_limit_sen, reset_month, period, deadline) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const [category, limitSen, resetMonth, period, deadline] of benefits) {
      insertBenefit.run("Acme Sdn Bhd", category, limitSen, resetMonth, period, deadline);
    }

    const insurance: [string, number, string][] = [
      ["hospitalisation", 10000000, ""],
      ["surgery", 10000000, ""],
      ["medical", 500000, "Outpatient capped at RM5,000/yr"],
      ["dental", 0, "Routine dental excluded; accident-related dental covered"],
      ["optical", 0, "Optical not covered"],
    ];
    const insertInsurance = db.prepare(
      "INSERT INTO insurance (plan, category, covered, annual_limit_sen, exclusion_notes, period) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const [category, limitSen, notes] of insurance) {
      insertInsurance.run("MyHealth Plus", category, limitSen > 0 ? 1 : 0, limitSen, notes, DEMO_PERIOD);
    }

    // medical, dental and vaccination share the Section 45(3)(a) RM9,000 pool
    // (limit_group 'medical'); dental also has its own RM1,000 sub-limit inside it.
    const relief: [string, string, string, number, number | null][] = [
      ["medical", "Section 45(3)(a)", "medical", 900000, null],
      ["dental", "Section 45(3)(a)", "medical", 900000, 100000],
      ["vaccination", "Section 45(3)(a)", "medical", 900000, null],
      ["optical", "Section 45(3)(n)", "optical", 275000, null],
      ["wellness", "Section 45(3)(m)", "wellness", 100000, null],
    ];
    const insertRelief = db.prepare(
      "INSERT INTO relief_rules (category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen, eligibility_notes, period) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const [category, section, group, limitSen, sublimitSen] of relief) {
      insertRelief.run(
        category,
        section,
        group,
        limitSen,
        sublimitSen,
        "DEMO VALUE — simplified, not verified policy",
        DEMO_PERIOD
      );
    }
  });

  seed();
  console.log("Seeded demo data (Aina / Acme Sdn Bhd / MyHealth Plus).");
}
