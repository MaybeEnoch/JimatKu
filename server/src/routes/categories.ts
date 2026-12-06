import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { conflict, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";

export const categoriesRouter = Router();

interface Row {
  id: number;
  key: string;
  name: string;
  kind: "expense" | "income";
  builtin: number;
  archived: number;
  color: string | null;
}

const api = (r: Row, used: number) => ({ id: r.id, key: r.key, name: r.name, kind: r.kind, builtin: r.builtin === 1, archived: r.archived === 1, color: r.color, usedCount: used });

const usage = (userId: number, key: string, kind: string): number =>
  (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND category_key = ?").get(userId, key) as { n: number }).n +
  (kind === "expense"
    ? (db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE user_id = ? AND spending_category = ?").get(userId, key) as { n: number }).n +
      (db.prepare("SELECT COUNT(*) AS n FROM budgets WHERE user_id = ? AND category = ?").get(userId, key) as { n: number }).n
    : 0);

categoriesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const kind = req.query.kind === "expense" || req.query.kind === "income" ? req.query.kind : null;
    const rows = db
      .prepare(`SELECT * FROM categories WHERE user_id = ? ${kind ? "AND kind = ?" : ""} ${req.query.archived === "1" ? "" : "AND archived = 0"} ORDER BY kind DESC, builtin DESC, id`)
      .all(...(kind ? [userId, kind] : [userId])) as Row[];
    res.json({ categories: rows.map((r) => api(r, usage(userId, r.key, r.kind))) });
  })
);

const slug = (name: string) =>
  name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "category";

categoriesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const b = z.object({ name: z.string().trim().min(1).max(40), kind: z.enum(["expense", "income"]), color: z.string().max(20).nullable().optional() }).parse(req.body ?? {});
    if (db.prepare("SELECT 1 FROM categories WHERE user_id = ? AND kind = ? AND LOWER(name) = LOWER(?)").get(userId, b.kind, b.name)) {
      throw conflict("category_exists", "you already have a category with that name");
    }
    let key = `custom_${slug(b.name)}`;
    for (let n = 2; db.prepare("SELECT 1 FROM categories WHERE user_id = ? AND key = ?").get(userId, key); n++) key = `custom_${slug(b.name)}_${n}`;
    const info = db.prepare("INSERT INTO categories (user_id, key, name, kind, builtin, color) VALUES (?, ?, ?, ?, 0, ?)").run(userId, key, b.name, b.kind, b.color ?? null);
    const row = db.prepare("SELECT * FROM categories WHERE id = ?").get(info.lastInsertRowid) as Row;
    res.status(201).json(api(row, 0));
  })
);

const owned = (id: number): Row => {
  const row = db.prepare("SELECT * FROM categories WHERE id = ? AND user_id = ?").get(id, currentUserId()) as Row | undefined;
  if (!row) throw notFound("not_found", "category not found");
  return row;
};
const idOf = (raw: string) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw notFound("not_found", "category not found");
  return id;
};

categoriesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = owned(idOf(req.params.id));
    const b = z
      .object({ name: z.string().trim().min(1).max(40), color: z.string().max(20).nullable(), archived: z.boolean() })
      .partial()
      .refine((v) => Object.keys(v).length > 0, "nothing to change")
      .parse(req.body ?? {});
    db.prepare("UPDATE categories SET name = ?, color = ?, archived = ? WHERE id = ?").run(
      b.name ?? row.name,
      b.color === undefined ? row.color : b.color,
      b.archived === undefined ? row.archived : b.archived ? 1 : 0,
      row.id
    );
    const next = owned(row.id);
    res.json(api(next, usage(currentUserId(), next.key, next.kind)));
  })
);

// DELETE — a custom category nothing uses. Otherwise archive it (history keeps its label).
categoriesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = owned(idOf(req.params.id));
    if (row.builtin) throw conflict("builtin_category", "built-in categories cannot be deleted: archive it instead");
    if (usage(currentUserId(), row.key, row.kind) > 0) throw conflict("category_in_use", "this category is used by transactions: archive it instead");
    db.prepare("DELETE FROM categories WHERE id = ?").run(row.id);
    res.json({ deleted: true, id: row.id });
  })
);
