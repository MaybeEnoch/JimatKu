import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";

export const balancesRouter = Router();

// 13 ⭐ GET /api/balances — used and remaining for each benefit and relief
balancesRouter.get("/", (_req, res) => {
  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string; insurance_plan: string };

  const rows = db
    .prepare(
      `SELECT c.channel, r.category, SUM(c.amount) AS used FROM claims c
       JOIN receipts r ON r.id = c.receipt_id
       WHERE r.user_id = ? AND c.status IN ('pending','submitted','paid')
       GROUP BY c.channel, r.category`
    )
    .all(DEFAULT_USER_ID) as { channel: string; category: string; used: number }[];

  const usedFor = (channel: string, category: string) =>
    rows.find((r) => r.channel === channel && r.category === category)?.used ?? 0;

  const company = (
    db.prepare("SELECT category, annual_limit, deadline FROM benefits WHERE employer = ?").all(
      user.employer
    ) as { category: string; annual_limit: number; deadline: string }[]
  ).map((b) => ({
    channel: "company",
    category: b.category,
    limit: b.annual_limit,
    used: usedFor("company", b.category),
    remaining: Math.max(0, b.annual_limit - usedFor("company", b.category)),
    deadline: b.deadline,
  }));

  const insurance = (
    db.prepare("SELECT category, covered, annual_limit, exclusion_notes FROM insurance WHERE plan = ?").all(
      user.insurance_plan
    ) as { category: string; covered: number; annual_limit: number; exclusion_notes: string }[]
  )
    .filter((r) => r.covered)
    .map((r) => ({
      channel: "insurance",
      category: r.category,
      limit: r.annual_limit,
      used: usedFor("insurance", r.category),
      remaining: Math.max(0, r.annual_limit - usedFor("insurance", r.category)),
    }));

  const tax = (
    db.prepare("SELECT category, lhdn_section, relief_limit FROM relief_rules").all() as {
      category: string;
      lhdn_section: string;
      relief_limit: number;
    }[]
  ).map((r) => ({
    channel: "tax",
    category: r.category,
    lhdn_section: r.lhdn_section,
    limit: r.relief_limit,
    used: usedFor("tax", r.category),
    remaining: Math.max(0, r.relief_limit - usedFor("tax", r.category)),
  }));

  res.json({ company, insurance, tax });
});
