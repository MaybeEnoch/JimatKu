import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { senToRm, usageByChannel } from "../util.js";
import { periodForDate } from "../rules/index.js";

export const remindersRouter = Router();

// 14 ⭐ GET /api/reminders — deadlines derived from period rule data
remindersRouter.get("/", (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const period = periodForDate(today);

  const pending = db
    .prepare(
      `SELECT c.channel, c.amount_sen, c.category, r.merchant, r.receipt_date FROM claims c
       LEFT JOIN receipts r ON r.id = c.receipt_id
       WHERE c.is_active = 1 AND c.status = 'pending' AND r.user_id = ?`
    )
    .all(DEFAULT_USER_ID) as {
    channel: string;
    amount_sen: number;
    category: string | null;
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
    const deadline = benefits[0]?.deadline ?? `${period}-12-31`;
    reminders.push({
      type: "deadline",
      title: "Submit company claims before benefits reset",
      detail: `${companyPending.length} pending company claim(s), RM${senToRm(totalSen)} total — submit to HR before the deadline or lose it.`,
      date: deadline,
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

  for (const b of benefits) {
    const usedSen = usage.company[b.category] ?? 0;
    if (usedSen === 0) continue;
    const remainingSen = b.annual_limit_sen - usedSen;
    if (remainingSen <= 0) continue;
    reminders.push({
      type: "reset",
      title: `Unused ${b.category} benefit: RM${senToRm(remainingSen)} left`,
      detail: `Your ${b.category} benefit (RM${senToRm(b.annual_limit_sen)}/yr) still has RM${senToRm(remainingSen)} unclaimed — use it before it resets.`,
      date: b.deadline,
    });
  }

  reminders.sort((a, b) => a.date.localeCompare(b.date));
  res.json(reminders);
});
