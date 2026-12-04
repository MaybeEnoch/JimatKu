import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";

export const remindersRouter = Router();

interface PendingClaim {
  channel: string;
  amount: number;
  category: string | null;
  merchant: string | null;
}

const COMPANY_DEADLINE = "2026-12-31";
const TAX_DEADLINE = "2026-12-31";

// 14 ⭐ GET /api/reminders — upcoming resets and deadlines
remindersRouter.get("/", (_req, res) => {
  const pending = db
    .prepare(
      `SELECT c.channel, c.amount, r.category, r.merchant FROM claims c
       LEFT JOIN receipts r ON r.id = c.receipt_id
       WHERE c.status = 'pending'`
    )
    .all() as PendingClaim[];

  const reminders: {
    type: string;
    title: string;
    detail: string;
    date: string;
  }[] = [];

  const companyPending = pending.filter((c) => c.channel === "company");
  if (companyPending.length > 0) {
    const total = companyPending.reduce((s, c) => s + c.amount, 0);
    reminders.push({
      type: "deadline",
      title: "Submit company claims before benefits reset",
      detail: `${companyPending.length} pending company claim(s), RM${total} total — submit to HR before the deadline or lose it.`,
      date: COMPANY_DEADLINE,
    });
  }

  const taxPending = pending.filter((c) => c.channel === "tax");
  if (taxPending.length > 0) {
    const total = taxPending.reduce((s, c) => s + c.amount, 0);
    reminders.push({
      type: "deadline",
      title: "File tax relief receipts before year-end",
      detail: `RM${total} in eligible receipts — keep them for your LHDN e-Filing (claim by ${TAX_DEADLINE}).`,
      date: TAX_DEADLINE,
    });
  }

  // Benefits that reset each year — warn when the window is closing
  const user = db
    .prepare("SELECT employer FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string };
  const benefits = db
    .prepare("SELECT category, annual_limit, deadline FROM benefits WHERE employer = ?")
    .all(user.employer) as { category: string; annual_limit: number; deadline: string }[];
  const usage = db
    .prepare(
      `SELECT r.category, SUM(c.amount) AS used FROM claims c
       JOIN receipts r ON r.id = c.receipt_id
       WHERE c.channel = 'company' AND c.status IN ('pending','submitted','paid')
       GROUP BY r.category`
    )
    .all() as { category: string; used: number }[];

  for (const b of benefits) {
    const used = usage.find((u) => u.category === b.category)?.used ?? 0;
    if (used === 0) continue;
    const remaining = b.annual_limit - used;
    if (remaining <= 0) continue;
    reminders.push({
      type: "reset",
      title: `Unused ${b.category} benefit: RM${remaining} left`,
      detail: `Your ${b.category} benefit (RM${b.annual_limit}/yr) still has RM${remaining} unclaimed — use it before it resets.`,
      date: b.deadline,
    });
  }

  reminders.sort((a, b) => a.date.localeCompare(b.date));
  res.json(reminders);
});
