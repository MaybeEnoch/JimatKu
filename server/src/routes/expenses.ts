/**
 * Expense tracker v1: everyday spending, on top of the receipts ledger.
 * An expense is a manual receipt row with a spending category and no file, exactly like
 * the CSV import creates, so it also shows up in the monthly statement and budgets and can
 * still be opened in Receipts to check for claims and tax relief. Only hand-added, never
 * checked entries can be edited or deleted here; receipts with files are shown read-only.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { isRealDate, today } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { conflict, notFound } from "../lib/errors.js";
import { SPENDING_CATEGORIES, suggestCategory } from "./importCsv.js";

export const expensesRouter = Router();

interface Row {
  id: number;
  receipt_date: string | null;
  merchant_name: string | null;
  total_sen: number | null;
  spending_category: string | null;
  extraction_source: string | null;
  file_id: string | null;
  status: string;
  current_check_id: number | null;
}

const COUNTED = "('needs_review','ready','checked')";
const MAX_SEN = 100_000_000; // RM1,000,000: a typo guard, not a rule

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

const editable = (r: Row) => r.extraction_source === "manual" && r.file_id === null && r.current_check_id === null;

const itemApi = (r: Row) => ({
  id: r.id,
  date: r.receipt_date,
  description: r.merchant_name ?? "",
  category: r.spending_category ?? "uncategorised",
  amountSen: r.total_sen ?? 0,
  hasFile: r.file_id !== null,
  status: r.status,
  editable: editable(r),
});

const monthTotal = (month: string): number =>
  (
    db
      .prepare(
        `SELECT COALESCE(SUM(total_sen), 0) AS s FROM receipts
          WHERE user_id = ? AND receipt_date LIKE ? || '%' AND status IN ${COUNTED}`
      )
      .get(currentUserId(), month) as { s: number }
  ).s;

const listQuery = z.object({
  month: monthSchema.default(() => today().slice(0, 7)),
  category: z.enum([...SPENDING_CATEGORIES, "uncategorised"]).optional(),
  q: z.string().trim().max(80).optional(),
});

// GET /api/expenses?month=2026-12&category=food&q=coffee
expensesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const rows = db
      .prepare(
        `SELECT id, receipt_date, merchant_name, total_sen, spending_category, extraction_source, file_id, status, current_check_id
           FROM receipts
          WHERE user_id = ? AND receipt_date LIKE ? || '%' AND status IN ${COUNTED}
          ORDER BY receipt_date DESC, id DESC`
      )
      .all(currentUserId(), q.month) as Row[];

    const budgets = new Map(
      (db.prepare("SELECT category, limit_sen FROM budgets WHERE user_id = ?").all(currentUserId()) as { category: string; limit_sen: number }[]).map(
        (b) => [b.category, b.limit_sen]
      )
    );
    const totals = new Map<string, number>();
    let total = 0;
    for (const r of rows) {
      const cat = r.spending_category ?? "uncategorised";
      totals.set(cat, (totals.get(cat) ?? 0) + (r.total_sen ?? 0));
      total += r.total_sen ?? 0;
    }
    const byCategory = [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([category, sen]) => {
        const limit = budgets.get(category) ?? null;
        const ratio = limit ? sen / limit : 0;
        return {
          category,
          sen,
          sharePercent: total > 0 ? Math.round((sen / total) * 100) : 0,
          budgetLimitSen: limit,
          level: limit === null ? null : ratio >= 1 ? "red" : ratio >= 0.8 ? "amber" : "ok",
        };
      });

    const needle = q.q?.toLowerCase();
    const shown = rows.filter(
      (r) =>
        (!q.category || (r.spending_category ?? "uncategorised") === q.category) &&
        (!needle || (r.merchant_name ?? "").toLowerCase().includes(needle))
    );
    const days = new Map<string, { date: string; totalSen: number; items: ReturnType<typeof itemApi>[] }>();
    for (const r of shown) {
      const date = r.receipt_date ?? q.month;
      const day = days.get(date) ?? { date, totalSen: 0, items: [] };
      day.totalSen += r.total_sen ?? 0;
      day.items.push(itemApi(r));
      days.set(date, day);
    }

    res.json({
      month: q.month,
      totalSen: total,
      prevTotalSen: monthTotal(prevMonth(q.month)),
      count: rows.length,
      byCategory,
      days: [...days.values()],
    });
  })
);

// GET /api/expenses/suggest?text=grab to klcc -> { category }
expensesRouter.get("/suggest", (req, res) => {
  const text = z.string().max(120).default("").parse(req.query.text);
  res.json({ category: suggestCategory(text) });
});

const createSchema = z.object({
  date: z.string().refine(isRealDate, "not a real calendar date"),
  description: z.string().trim().min(1).max(120),
  amountSen: z.number().int().min(1).max(MAX_SEN),
  category: z.enum(SPENDING_CATEGORIES).optional(),
});

function getRow(id: number): Row {
  const row = db
    .prepare(
      `SELECT id, receipt_date, merchant_name, total_sen, spending_category, extraction_source, file_id, status, current_check_id
         FROM receipts WHERE id = ? AND user_id = ?`
    )
    .get(id, currentUserId()) as Row | undefined;
  if (!row) throw notFound("not_found", "expense not found");
  return row;
}

const idOf = (raw: string) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw notFound("not_found", "expense not found");
  return id;
};

// POST /api/expenses — quick add. The category is guessed from the description when left out.
expensesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = createSchema.parse(req.body ?? {});
    const info = db
      .prepare(
        `INSERT INTO receipts (user_id, status, extraction_source, merchant_name, receipt_date, total_sen, spending_category, stage, progress, overall_confidence)
         VALUES (?, 'needs_review', 'manual', ?, ?, ?, ?, 'Ready for review', 100, 1)`
      )
      .run(currentUserId(), body.description, body.date, body.amountSen, body.category ?? suggestCategory(body.description));
    res.status(201).json(itemApi(getRow(Number(info.lastInsertRowid))));
  })
);

const patchSchema = createSchema.partial().refine((b) => Object.keys(b).length > 0, "nothing to change");

// PATCH /api/expenses/:id — hand-added, unchecked entries only.
expensesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = idOf(req.params.id);
    const row = getRow(id);
    if (!editable(row)) throw conflict("not_editable", "only hand-added entries that were never checked can be edited here");
    const body = patchSchema.parse(req.body ?? {});
    db.prepare(
      `UPDATE receipts SET merchant_name = ?, receipt_date = ?, total_sen = ?, spending_category = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(
      body.description ?? row.merchant_name,
      body.date ?? row.receipt_date,
      body.amountSen ?? row.total_sen,
      body.category ?? row.spending_category,
      id
    );
    res.json(itemApi(getRow(id)));
  })
);

// DELETE /api/expenses/:id
expensesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = idOf(req.params.id);
    if (!editable(getRow(id))) throw conflict("not_editable", "only hand-added entries that were never checked can be deleted here");
    db.prepare("DELETE FROM receipts WHERE id = ?").run(id);
    res.json({ deleted: true, id });
  })
);
