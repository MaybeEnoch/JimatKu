/** Groups: a label for transactions that belong together (a trip, an event, a project). */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { conflict, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { baseCurrency, toBase } from "../finance/ledger.js";

export const groupsRouter = Router();

interface Row {
  id: number;
  name: string;
  note: string | null;
  archived: number;
  created_at: string;
}

function api(userId: number, g: Row) {
  const base = baseCurrency(userId);
  const rows = db
    .prepare(
      `SELECT t.type, t.amount_sen, a.currency FROM transactions t JOIN accounts a ON a.id = t.account_id
        WHERE t.user_id = ? AND t.group_id = ? AND t.type IN ('expense','income')`
    )
    .all(userId, g.id) as { type: string; amount_sen: number; currency: string }[];
  let expense = 0;
  let income = 0;
  for (const r of rows) (r.type === "expense" ? (expense += toBase(userId, r.amount_sen, r.currency, base)) : (income += toBase(userId, r.amount_sen, r.currency, base)));
  return { id: g.id, name: g.name, note: g.note, archived: g.archived === 1, expenseSen: expense, incomeSen: income, count: rows.length };
}

groupsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const rows = db.prepare(`SELECT * FROM tx_groups WHERE user_id = ? ${req.query.archived === "1" ? "" : "AND archived = 0"} ORDER BY id DESC`).all(userId) as Row[];
    res.json({ groups: rows.map((g) => api(userId, g)) });
  })
);

const nameSchema = z.string().trim().min(1).max(60);
const noteSchema = z.string().trim().max(200).nullable();

groupsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const b = z.object({ name: nameSchema, note: noteSchema.optional() }).parse(req.body ?? {});
    if (db.prepare("SELECT 1 FROM tx_groups WHERE user_id = ? AND LOWER(name) = LOWER(?) AND archived = 0").get(userId, b.name)) throw conflict("group_exists", "you already have a group with that name");
    const info = db.prepare("INSERT INTO tx_groups (user_id, name, note) VALUES (?, ?, ?)").run(userId, b.name, b.note || null);
    res.status(201).json(api(userId, db.prepare("SELECT * FROM tx_groups WHERE id = ?").get(info.lastInsertRowid) as Row));
  })
);

const owned = (raw: string): Row => {
  const id = Number(raw);
  const row = Number.isInteger(id) ? (db.prepare("SELECT * FROM tx_groups WHERE id = ? AND user_id = ?").get(id, currentUserId()) as Row | undefined) : undefined;
  if (!row) throw notFound("not_found", "group not found");
  return row;
};

groupsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const g = owned(req.params.id);
    const b = z
      .object({ name: nameSchema, note: noteSchema, archived: z.boolean() })
      .partial()
      .refine((v) => Object.keys(v).length > 0, "nothing to change")
      .parse(req.body ?? {});
    db.prepare("UPDATE tx_groups SET name = ?, note = ?, archived = ? WHERE id = ?").run(
      b.name ?? g.name,
      b.note === undefined ? g.note : b.note || null,
      b.archived === undefined ? g.archived : b.archived ? 1 : 0,
      g.id
    );
    res.json(api(currentUserId(), owned(req.params.id)));
  })
);

// DELETE — transactions stay, they just lose the label.
groupsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const g = owned(req.params.id);
    db.prepare("DELETE FROM tx_groups WHERE id = ?").run(g.id);
    res.json({ deleted: true, id: g.id });
  })
);
