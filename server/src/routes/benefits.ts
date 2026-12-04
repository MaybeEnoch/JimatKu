import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";

export const benefitsRouter = Router();

benefitsRouter.get("/", (_req, res) => {
  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string; insurance_plan: string };

  const benefits = db
    .prepare("SELECT category, annual_limit, reset_month, deadline FROM benefits WHERE employer = ?")
    .all(user.employer) as { category: string; annual_limit: number; reset_month: number; deadline: string }[];

  const insurance = db
    .prepare("SELECT category, covered, annual_limit, exclusion_notes FROM insurance WHERE plan = ?")
    .all(user.insurance_plan) as {
    category: string;
    covered: number;
    annual_limit: number;
    exclusion_notes: string;
  }[];

  const relief = db
    .prepare("SELECT category, lhdn_section, relief_limit, eligibility_notes FROM relief_rules")
    .all() as { category: string; lhdn_section: string; relief_limit: number; eligibility_notes: string }[];

  res.json({
    company: { employer: user.employer, benefits },
    insurance: { plan: user.insurance_plan, coverage: insurance },
    tax: { source: "LHDN relief rules (simplified)", rules: relief },
  });
});
