import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { senToRm, usageByChannel } from "../util.js";
import { periodForDate } from "../rules/index.js";

export const remindersRouter = Router();

// 14 ⭐ GET /api/reminders — deadlines derived from period rule data.
// Benefits with zero usage also produce "use it or lose it" reminders.
remindersRouter.get("/", (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const period = periodForDate(today);

  const pending = db
    .prepare(
      `SELECT c.channel, c.amount_sen, c.category, c.period, r.merchant, r.receipt_date FROM claims c
       LEFT JOIN receipts r ON r.id = c.receipt_id
       WHERE c.is_active = 1 AND c.status = 'pending' AND c.period = ? AND r.user_id = ?`
    )
    .all(period, DEFAULT_USER_ID) as {
    channel: string;
    amount_sen: number;
    category: string | null;
    period: number;
    merchant: string | null;
    receipt_date: string | null;
  }[];

  const user = db
    .prepare("SELECT employer FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string };

  const usage = usageByChannel(DEFAULT_USER_ID, period);
  const benefits = db
    .prepare(
      "SELECT category, annual_limit_sen, deadline FROM benefits WHERE employer = ? AND period = ?"
    )
    .all(user.employer, period) as {
    category: string;
    annual_limit_sen: number;
    deadline: string;
  }[];

  const reminders: { type: string; title: string; detail: string; date: string }[] = [];

  const companyPending = pending.filter((c) => c.channel === "company");
  if (companyPending.length > 0) {
    const totalSen = companyPending.reduce((s, c) => s + c.amount_sen, 0);
    const earliest = companyPending
      .map((c) => benefits.find((b) => b.category === c.category)?.deadline)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? `${period}-12-31`;
    reminders.push({
      type: "deadline",
      title: "Submit company claims before benefits reset",
      detail: `${companyPending.length} pending company claim(s), RM${senToRm(totalSen)} total — submit to HR before the deadline or lose it.`,
      date: earliest,
    });
  }

  const taxPending = pending.filter((c) => c.channel === "tax");
  if (taxPending.length > 0) {
    const totalSen = taxPending.reduce((s, c) => s + c.amount_sen, 0);
    reminders.push({
      type: "deadline",
      title: "Keep tax-relief receipts for LHDN e-Filing",
      detail: `RM${senToRm(totalSen)} in relief-eligible receipts — retain them for e-Filing in the ${period + 1} season. Filing deadline must be confirmed with LHDN.`,
      date: `${period}-12-31`,
    });
  }

  // Unused-benefit reminders cover both partially used and untouched
  // allowances: every category with room left before its deadline.
  for (const b of benefits) {
    const usedSen = usage.company[b.category] ?? 0;
    const remainingSen = b.annual_limit_sen - usedSen;
    if (remainingSen <= 0 || b.deadline <= today) continue;
    const unused = usedSen === 0;
    reminders.push({
      type: "reset",
      title: unused
        ? `Unused ${b.category} benefit: RM${senToRm(remainingSen)} available`
        : `Unused ${b.category} benefit: RM${senToRm(remainingSen)} left`,
      detail: unused
        ? `Your ${b.category} benefit (RM${senToRm(b.annual_limit_sen)}/yr) is completely unused — use it before it resets.`
        : `Your ${b.category} benefit (RM${senToRm(b.annual_limit_sen)}/yr) still has RM${senToRm(remainingSen)} unclaimed — use it before it resets.`,
      date: b.deadline,
    });
  }

  reminders.sort((a, b) => a.date.localeCompare(b.date));
  res.json(reminders);
});
