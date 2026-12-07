/** Recurring transactions (rent, salary, subscriptions) and instalment plans (pay over time). */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { isRealDate } from "../lib/dates.js";
import { badRequest, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { instalmentAmount, materialiseDue, occurrence } from "../finance/schedule.js";
import { resolve } from "./transactions.js";

export const recurringRouter = Router();
export const instalmentsRouter = Router();

const MAX_SEN = 100_000_000_000;
const date = z.string().refine(isRealDate, "not a real calendar date");

/* ---------- Recurring rules ---------- */

interface RuleRow {
  id: number;
  type: "expense" | "income" | "transfer";
  amount_sen: number;
  account_id: number;
  account_name: string;
  to_account_id: number | null;
  to_account_name: string | null;
  category_key: string | null;
  note: string | null;
  frequency: "weekly" | "monthly" | "yearly";
  start_date: string;
  end_date: string | null;
  last_date: string | null;
  active: number;
}

const RULE_SELECT = `SELECT r.*, a.name AS account_name, ta.name AS to_account_name
  FROM recurring_rules r JOIN accounts a ON a.id = r.account_id LEFT JOIN accounts ta ON ta.id = r.to_account_id`;

/** The next date this rule will produce a transaction, if any. */
function nextDate(r: RuleRow): string | null {
  if (!r.active) return null;
  for (let n = 0; n < 6000; n++) {
    const d = occurrence(r.start_date, r.frequency, n);
    if (r.end_date && d > r.end_date) return null;
    if (!r.last_date || d > r.last_date) return d;
  }
  return null;
}

const ruleApi = (r: RuleRow) => ({
  id: r.id,
  type: r.type,
  amountSen: r.amount_sen,
  accountId: r.account_id,
  accountName: r.account_name,
  toAccountId: r.to_account_id,
  toAccountName: r.to_account_name,
  category: r.category_key,
  note: r.note ?? "",
  frequency: r.frequency,
  startDate: r.start_date,
  endDate: r.end_date,
  lastDate: r.last_date,
  nextDate: nextDate(r),
  active: r.active === 1,
});

const ruleBody = z.object({
  type: z.enum(["expense", "income", "transfer"]),
  amountSen: z.number().int().min(1).max(MAX_SEN),
  accountId: z.number().int().positive(),
  toAccountId: z.number().int().positive().nullable().optional(),
  categoryKey: z.string().min(1).max(60).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  startDate: date,
  endDate: date.nullable().optional(),
});

recurringRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const userId = currentUserId();
    materialiseDue(userId);
    const rows = db.prepare(`${RULE_SELECT} WHERE r.user_id = ? ORDER BY r.active DESC, r.id DESC`).all(userId) as RuleRow[];
    res.json({ rules: rows.map(ruleApi) });
  })
);

const owned = (raw: string): RuleRow => {
  const id = Number(raw);
  const row = Number.isInteger(id) ? (db.prepare(`${RULE_SELECT} WHERE r.id = ? AND r.user_id = ?`).get(id, currentUserId()) as RuleRow | undefined) : undefined;
  if (!row) throw notFound("not_found", "recurring transaction not found");
  return row;
};

recurringRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const b = ruleBody.parse(req.body ?? {});
    if (b.endDate && b.endDate < b.startDate) throw badRequest("bad_range", "the end date must not be before the start date");
    const r = resolve(userId, { type: b.type, date: b.startDate, amountSen: b.amountSen, accountId: b.accountId, toAccountId: b.toAccountId, categoryKey: b.categoryKey, note: b.note });
    const info = db
      .prepare(
        `INSERT INTO recurring_rules (user_id, type, amount_sen, account_id, to_account_id, category_key, note, frequency, start_date, end_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, r.type, r.amountSen, r.accountId, r.toAccountId, r.categoryKey, r.note, b.frequency, b.startDate, b.endDate ?? null);
    materialiseDue(userId); // a rule that starts today or earlier produces its first transaction straight away
    res.status(201).json(ruleApi(owned(String(info.lastInsertRowid))));
  })
);

recurringRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = owned(req.params.id);
    const b = z
      .object({ active: z.boolean(), amountSen: z.number().int().min(1).max(MAX_SEN), note: z.string().trim().max(200).nullable(), endDate: date.nullable() })
      .partial()
      .refine((v) => Object.keys(v).length > 0, "nothing to change")
      .parse(req.body ?? {});
    if (b.endDate && b.endDate < row.start_date) throw badRequest("bad_range", "the end date must not be before the start date");
    db.prepare("UPDATE recurring_rules SET active = ?, amount_sen = ?, note = ?, end_date = ? WHERE id = ?").run(
      b.active === undefined ? row.active : b.active ? 1 : 0,
      b.amountSen ?? row.amount_sen,
      b.note === undefined ? row.note : b.note || null,
      b.endDate === undefined ? row.end_date : b.endDate,
      row.id
    );
    res.json(ruleApi(owned(req.params.id)));
  })
);

// DELETE — transactions it already made stay, just no longer linked to a rule.
recurringRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = owned(req.params.id);
    db.transaction(() => {
      db.prepare("UPDATE transactions SET recurring_id = NULL WHERE recurring_id = ? AND user_id = ?").run(row.id, currentUserId());
      db.prepare("DELETE FROM recurring_rules WHERE id = ?").run(row.id);
    })();
    res.json({ deleted: true, id: row.id });
  })
);

/* ---------- Instalment plans ---------- */

interface PlanRow {
  id: number;
  name: string;
  total_sen: number;
  months: number;
  start_date: string;
  account_id: number;
  account_name: string;
  category_key: string | null;
  paid_count: number;
}

const PLAN_SELECT = "SELECT p.*, a.name AS account_name FROM instalment_plans p JOIN accounts a ON a.id = p.account_id";

const planApi = (p: PlanRow) => ({
  id: p.id,
  name: p.name,
  totalSen: p.total_sen,
  months: p.months,
  monthlySen: instalmentAmount(p.total_sen, p.months, 0),
  startDate: p.start_date,
  accountId: p.account_id,
  accountName: p.account_name,
  category: p.category_key,
  paidCount: p.paid_count,
  paidSen: Array.from({ length: p.paid_count }, (_, i) => instalmentAmount(p.total_sen, p.months, i)).reduce((a, b) => a + b, 0),
  nextDate: p.paid_count < p.months ? occurrence(p.start_date, "monthly", p.paid_count) : null,
  done: p.paid_count >= p.months,
});

instalmentsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const userId = currentUserId();
    materialiseDue(userId);
    const rows = db.prepare(`${PLAN_SELECT} WHERE p.user_id = ? ORDER BY (p.paid_count >= p.months), p.id DESC`).all(userId) as PlanRow[];
    res.json({ plans: rows.map(planApi) });
  })
);

instalmentsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const b = z
      .object({
        name: z.string().trim().min(1).max(80),
        totalSen: z.number().int().min(1).max(MAX_SEN),
        months: z.number().int().min(2).max(120),
        startDate: date,
        accountId: z.number().int().positive(),
        categoryKey: z.string().min(1).max(60).nullable().optional(),
      })
      .parse(req.body ?? {});
    if (b.totalSen < b.months) throw badRequest("too_small", "the total is too small to split that many ways");
    const r = resolve(userId, { type: "expense", date: b.startDate, amountSen: b.totalSen, accountId: b.accountId, categoryKey: b.categoryKey, note: b.name });
    const info = db
      .prepare("INSERT INTO instalment_plans (user_id, name, total_sen, months, start_date, account_id, category_key) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(userId, b.name, b.totalSen, b.months, b.startDate, r.accountId, r.categoryKey);
    materialiseDue(userId);
    res.status(201).json(planApi(db.prepare(`${PLAN_SELECT} WHERE p.id = ?`).get(info.lastInsertRowid) as PlanRow));
  })
);

instalmentsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) ? (db.prepare("SELECT id FROM instalment_plans WHERE id = ? AND user_id = ?").get(id, currentUserId()) as { id: number } | undefined) : undefined;
    if (!row) throw notFound("not_found", "instalment plan not found");
    db.transaction(() => {
      db.prepare("UPDATE transactions SET instalment_id = NULL WHERE instalment_id = ? AND user_id = ?").run(id, currentUserId());
      db.prepare("DELETE FROM instalment_plans WHERE id = ?").run(id);
    })();
    res.json({ deleted: true, id });
  })
);
