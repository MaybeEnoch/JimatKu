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
import { badRequest, notFound } from "../lib/errors.js";
import { SPENDING_CATEGORIES } from "./importCsv.js";

export const budgetsRouter = Router();

interface BudgetRow {
  category: string;
  limit_sen: number;
}

function usedSen(category: string): number {
  const month = today().slice(0, 7);
  return (
    db
      .prepare(
        `SELECT COALESCE(SUM(total_sen), 0) AS s FROM receipts
          WHERE user_id = ? AND spending_category = ? AND receipt_date LIKE ? || '%'
            AND status IN ('needs_review','ready','checked')`
      )
      .get(currentUserId(), category, month) as { s: number }
  ).s;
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
      .object({ category: z.enum(SPENDING_CATEGORIES), limitSen: z.number().int().min(1) })
      .parse(req.body ?? {});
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
    const category = z.enum(SPENDING_CATEGORIES).parse(req.params.category);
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
  created_at: string;
}

const goalApi = (g: GoalRow) => ({
  id: g.id,
  name: g.name,
  targetSen: g.target_sen,
  targetDate: g.target_date,
  savedSen: g.saved_sen,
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
      })
      .parse(req.body ?? {});
    const info = db
      .prepare("INSERT INTO goals (user_id, name, target_sen, target_date) VALUES (?, ?, ?, ?)")
      .run(currentUserId(), body.name, body.targetSen, body.targetDate ?? null);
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
      .object({ name: z.string().min(1).max(80), targetSen: z.number().int().min(1), targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), savedSen: z.number().int().min(0) })
      .partial()
      .parse(req.body ?? {});
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.name != null) sets.push("name = ?"), values.push(body.name);
    if (body.targetSen != null) sets.push("target_sen = ?"), values.push(body.targetSen);
    if (body.targetDate !== undefined) sets.push("target_date = ?"), values.push(body.targetDate);
    if (body.savedSen != null) sets.push("saved_sen = ?"), values.push(body.savedSen);
    if (sets.length > 0) db.prepare(`UPDATE goals SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    const updated = db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as GoalRow;
    res.json({ goal: goalApi(updated) });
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
