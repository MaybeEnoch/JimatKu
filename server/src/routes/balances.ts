import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { senToRm, usageByChannel } from "../util.js";
import { periodForDate } from "../rules/index.js";

export const balancesRouter = Router();

/**
 * 13 ⭐ GET /api/balances — period-scoped usage and remaining amounts.
 * The period is the current calendar year (seeded rules reset in January);
 * `?as_of=YYYY-MM-DD` can be passed to view another period.
 */
balancesRouter.get("/", (req, res) => {
  const asOf = typeof req.query.as_of === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.as_of)
    ? req.query.as_of
    : new Date().toISOString().slice(0, 10);
  const period = periodForDate(asOf);

  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string; insurance_plan: string };

  const usage = usageByChannel(DEFAULT_USER_ID, period);

  const company = (
    db
      .prepare(
        "SELECT category, annual_limit_sen, deadline FROM benefits WHERE employer = ? AND period = ?"
      )
      .all(user.employer, period) as { category: string; annual_limit_sen: number; deadline: string }[]
  ).map((b) => ({
    channel: "company",
    category: b.category,
    limit: senToRm(b.annual_limit_sen),
    used: senToRm(usage.company[b.category] ?? 0),
    remaining: senToRm(Math.max(0, b.annual_limit_sen - (usage.company[b.category] ?? 0))),
    deadline: b.deadline,
    period,
  }));

  const insurance = (
    db
      .prepare("SELECT category, covered, annual_limit_sen, exclusion_notes FROM insurance WHERE plan = ? AND period = ?")
      .all(user.insurance_plan, period) as {
      category: string;
      covered: number;
      annual_limit_sen: number;
      exclusion_notes: string;
    }[]
  )
    .filter((r) => r.covered)
    .map((r) => ({
      channel: "insurance",
      category: r.category,
      limit: senToRm(r.annual_limit_sen),
      used: senToRm(usage.insurance[r.category] ?? 0),
      remaining: senToRm(Math.max(0, r.annual_limit_sen - (usage.insurance[r.category] ?? 0))),
    }));

  // Shared relief groups: categories in one group consume a single cap.
  const relief = db
    .prepare("SELECT category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen FROM relief_rules WHERE period = ?")
    .all(period) as {
    category: string;
    lhdn_section: string;
    limit_group: string;
    relief_limit_sen: number;
    sublimit_sen: number | null;
  }[];

  const groups = new Map<
    string,
    { lhdn_section: string; limit_sen: number; categories: string[]; sublimits: { category: string; limit_sen: number }[] }
  >();
  for (const r of relief) {
    const g = groups.get(r.limit_group) ?? {
      lhdn_section: r.lhdn_section,
      limit_sen: r.relief_limit_sen,
      categories: [],
      sublimits: [],
    };
    g.categories.push(r.category);
    if (r.sublimit_sen !== null) g.sublimits.push({ category: r.category, limit_sen: r.sublimit_sen });
    groups.set(r.limit_group, g);
  }

  const tax = [...groups.entries()].map(([group, g]) => {
    const usedSen = usage.taxGroups[group] ?? 0;
    return {
      channel: "tax",
      group,
      categories: g.categories,
      lhdn_section: g.lhdn_section,
      limit: senToRm(g.limit_sen),
      used: senToRm(usedSen),
      remaining: senToRm(Math.max(0, g.limit_sen - usedSen)),
      sublimits: g.sublimits.map((s) => {
        const subUsed = usage.taxCategories[s.category] ?? 0;
        return {
          category: s.category,
          limit: senToRm(s.limit_sen),
          used: senToRm(subUsed),
          remaining: senToRm(Math.max(0, s.limit_sen - subUsed)),
        };
      }),
      period,
    };
  });

  res.json({ period, as_of: asOf, company, insurance, tax });
});
