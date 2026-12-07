/**
 * Budgets and savings goals (proposal 6.6). Budgets are per spending category;
 * the UI turns amber at 80% and red at 100% of the limit. Goals have a name,
 * target amount, target date and a simple progress amount.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { accountsWithBalances, baseCurrency, feedItems, toBase } from "../finance/ledger.js";

export const budgetsRouter = Router();

interface BudgetRow {
  category: string;
  limit_sen: number;
}

/** This month's spending in a category, in the base currency: ledger expenses plus receipts not yet paid from an account. */
function usedSen(category: string): number {
  const userId = currentUserId();
  const month = today().slice(0, 7);
  const base = baseCurrency(userId);
  return feedItems(userId, { from: `${month}-01`, to: `${month}-31`, types: ["expense"], categories: [category] }).reduce(
    (sum, i) => sum + toBase(userId, i.amountSen, i.accountCurrency ?? base, base),
    0
  );
}

const budgetApi = (b: BudgetRow) => {
  const used = usedSen(b.category);
  const ratio = b.limit_sen > 0 ? used / b.limit_sen : 0;
  return {
    category: b.category,
    limitSen: b.limit_sen,
    usedSen: used,
    // the UI colours: amber at 80%, red at 100% (computed here so it is code, not style)
    level: ratio >= 1 ? "red" : ratio >= 0.8 ? "amber" : "ok",
  };
};

budgetsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = db.prepare("SELECT category, limit_sen FROM budgets WHERE user_id = ? ORDER BY category").all(currentUserId()) as BudgetRow[];
    res.json({ budgets: rows.map(budgetApi) });
  })
);

budgetsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = z
      .object({ category: z.string().min(1).max(60), limitSen: z.number().int().min(1) })
      .parse(req.body ?? {});
    if (!db.prepare("SELECT 1 FROM categories WHERE user_id = ? AND key = ? AND kind = 'expense'").get(currentUserId(), body.category)) {
      throw badRequest("unknown_category", "that is not one of your expense categories");
    }
    db.prepare(
      `INSERT INTO budgets (user_id, category, limit_sen, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, category) DO UPDATE SET limit_sen = excluded.limit_sen, updated_at = datetime('now')`
    ).run(currentUserId(), body.category, body.limitSen);
    const row = db.prepare("SELECT category, limit_sen FROM budgets WHERE user_id = ? AND category = ?").get(currentUserId(), body.category) as BudgetRow;
    res.status(201).json(budgetApi(row));
  })
);

budgetsRouter.delete(
  "/:category",
  asyncHandler(async (req, res) => {
    const category = z.string().min(1).max(60).parse(req.params.category);
    db.prepare("DELETE FROM budgets WHERE user_id = ? AND category = ?").run(currentUserId(), category);
    res.json({ status: "ok" });
  })
);

export const goalsRouter = Router();

interface GoalRow {
  id: number;
  name: string;
  target_sen: number;
  target_date: string | null;
  saved_sen: number;
  account_id: number | null;
  created_at: string;
}

const accountNameOf = (id: number | null): string | null =>
  id === null ? null : ((db.prepare("SELECT name FROM accounts WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? null);

/** A goal's account must be one of the profile's own, and an asset (you cannot save into a debt). */
function checkGoalAccount(id: number): void {
  const a = db.prepare("SELECT type, card_kind FROM accounts WHERE id = ? AND user_id = ?").get(id, currentUserId()) as { type: string; card_kind: string | null } | undefined;
  if (!a) throw notFound("account_not_found", "account not found");
  if (a.type === "outstanding" || (a.type === "card" && a.card_kind === "credit")) throw badRequest("goal_account", "pick an account that holds money, not a debt");
}

const goalApi = (g: GoalRow) => ({
  id: g.id,
  name: g.name,
  targetSen: g.target_sen,
  targetDate: g.target_date,
  savedSen: g.saved_sen,
  accountId: g.account_id,
  accountName: accountNameOf(g.account_id),
  progressPercent: g.target_sen > 0 ? Math.min(100, Math.round((g.saved_sen / g.target_sen) * 100)) : 0,
  createdAt: g.created_at,
});

goalsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = db.prepare("SELECT * FROM goals WHERE user_id = ? ORDER BY id").all(currentUserId()) as GoalRow[];
    res.json({ goals: rows.map(goalApi) });
  })
);

goalsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(1).max(80),
        targetSen: z.number().int().min(1),
        targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        accountId: z.number().int().positive().nullable().optional(),
      })
      .parse(req.body ?? {});
    if (body.accountId) checkGoalAccount(body.accountId);
    const info = db
      .prepare("INSERT INTO goals (user_id, name, target_sen, target_date, account_id) VALUES (?, ?, ?, ?, ?)")
      .run(currentUserId(), body.name, body.targetSen, body.targetDate ?? null, body.accountId ?? null);
    const row = db.prepare("SELECT * FROM goals WHERE id = ?").get(info.lastInsertRowid) as GoalRow;
    res.status(201).json({ goal: goalApi(row) });
  })
);

goalsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid goal id");
    const row = db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ?").get(id, currentUserId()) as GoalRow | undefined;
    if (!row) throw notFound("not_found", "goal not found");
    const body = z
      .object({ name: z.string().min(1).max(80), targetSen: z.number().int().min(1), targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), savedSen: z.number().int().min(0), accountId: z.number().int().positive().nullable() })
      .partial()
      .parse(req.body ?? {});
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.name != null) sets.push("name = ?"), values.push(body.name);
    if (body.targetSen != null) sets.push("target_sen = ?"), values.push(body.targetSen);
    if (body.targetDate !== undefined) sets.push("target_date = ?"), values.push(body.targetDate);
    if (body.savedSen != null) sets.push("saved_sen = ?"), values.push(body.savedSen);
    if (body.accountId !== undefined) {
      if (body.accountId !== null) checkGoalAccount(body.accountId);
      sets.push("account_id = ?"), values.push(body.accountId);
    }
    if (sets.length > 0) db.prepare(`UPDATE goals SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    const updated = db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as GoalRow;
    res.json({ goal: goalApi(updated) });
  })
);

// POST /api/goals/:id/contribute { amountSen } — put money "away" for the goal (negative takes it back).
goalsRouter.post(
  "/:id/contribute",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid goal id");
    const row = db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ?").get(id, currentUserId()) as GoalRow | undefined;
    if (!row) throw notFound("not_found", "goal not found");
    const { amountSen } = z.object({ amountSen: z.number().int().refine((n) => n !== 0, "amount must not be zero") }).parse(req.body ?? {});
    const next = row.saved_sen + amountSen;
    if (next < 0) throw conflict("below_zero", "that is more than is saved for this goal");
    if (amountSen > 0 && row.account_id !== null) {
      // The money has to be in the account: what other goals already hold there is not free.
      const bal = (accountsWithBalances(currentUserId()).find((a) => a.id === row.account_id)?.balance_sen) ?? 0;
      const held = (db.prepare("SELECT COALESCE(SUM(saved_sen), 0) AS s FROM goals WHERE account_id = ? AND user_id = ?").get(row.account_id, currentUserId()) as { s: number }).s;
      if (held + amountSen > bal) throw conflict("not_enough_in_account", "there is not enough free money in that account");
    }
    db.prepare("UPDATE goals SET saved_sen = ? WHERE id = ?").run(next, id);
    res.json({ goal: goalApi(db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as GoalRow) });
  })
);

goalsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid goal id");
    const row = db.prepare("SELECT 1 FROM goals WHERE id = ? AND user_id = ?").get(id, currentUserId());
    if (!row) throw notFound("not_found", "goal not found");
    db.prepare("DELETE FROM goals WHERE id = ?").run(id);
    res.json({ status: "ok" });
  })
);
