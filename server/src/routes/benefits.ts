import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { senToRm } from "../util.js";

export const benefitsRouter = Router();

// 4 GET /api/benefits — all three rule sets for the seeded user
benefitsRouter.get("/", (_req, res) => {
  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string; insurance_plan: string };

  const benefits = db
    .prepare(
      "SELECT category, annual_limit_sen, reset_month, deadline FROM benefits WHERE employer = ?"
    )
    .all(user.employer) as { category: string; annual_limit_sen: number; reset_month: number; deadline: string }[];

  const insurance = db
    .prepare("SELECT category, covered, annual_limit_sen, exclusion_notes FROM insurance WHERE plan = ?")
    .all(user.insurance_plan) as {
    category: string;
    covered: number;
    annual_limit_sen: number;
    exclusion_notes: string;
  }[];

  const relief = db
    .prepare(
      "SELECT category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen, eligibility_notes, period FROM relief_rules"
    )
    .all() as {
    category: string;
    lhdn_section: string;
    limit_group: string;
    relief_limit_sen: number;
    sublimit_sen: number | null;
    eligibility_notes: string;
    period: number;
  }[];

  res.json({
    company: {
      employer: user.employer,
      benefits: benefits.map((b) => ({
        category: b.category,
        annual_limit: senToRm(b.annual_limit_sen),
        reset_month: b.reset_month,
        deadline: b.deadline,
      })),
    },
    insurance: {
      plan: user.insurance_plan,
      coverage: insurance.map((i) => ({
        category: i.category,
        covered: i.covered === 1,
        annual_limit: i.covered === 1 ? senToRm(i.annual_limit_sen) : 0,
        exclusion_notes: i.exclusion_notes,
      })),
    },
    tax: {
      source: "LHDN relief rules (DEMO VALUES — simplified, not verified policy)",
      rules: relief.map((r) => ({
        category: r.category,
        lhdn_section: r.lhdn_section,
        limit_group: r.limit_group,
        limit: senToRm(r.relief_limit_sen),
        sublimit: r.sublimit_sen === null ? null : senToRm(r.sublimit_sen),
        eligibility_notes: r.eligibility_notes,
        period: r.period,
      })),
    },
  });
});
