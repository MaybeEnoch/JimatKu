/** Data management: export everything the ledger holds as JSON or CSV, and bring a JSON export back in. */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { isRealDate } from "../lib/dates.js";
import { currentUserId } from "../lib/userContext.js";
import { baseCurrency, feedItems } from "../finance/ledger.js";

export const dataRouter = Router();

const FORMAT = "jimatku-ledger";

// GET /api/data/export — accounts, categories, groups, transactions, goals, budgets and currencies.
dataRouter.get(
  "/export",
  asyncHandler(async (_req, res) => {
    const userId = currentUserId();
    feedItems(userId); // catches recurring rules and instalments up first
    const all = (sql: string) => db.prepare(sql).all(userId);
    const body = {
      format: FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      baseCurrency: baseCurrency(userId),
      currencies: all("SELECT code, rate_to_base AS rateToBase FROM currencies WHERE user_id = ? ORDER BY code"),
      accounts: all("SELECT id, name, type, card_kind AS cardKind, currency, opening_sen AS openingSen, credit_limit_sen AS creditLimitSen, color, note, archived FROM accounts WHERE user_id = ? ORDER BY sort_order, id"),
      categories: all("SELECT key, name, kind, builtin, archived, color FROM categories WHERE user_id = ? ORDER BY id"),
      groups: all("SELECT id, name, note, archived FROM tx_groups WHERE user_id = ? ORDER BY id"),
      transactions: all(
        `SELECT type, date, amount_sen AS amountSen, account_id AS accountId, to_account_id AS toAccountId, to_amount_sen AS toAmountSen,
                category_key AS categoryKey, note, group_id AS groupId
           FROM transactions WHERE user_id = ? ORDER BY date, id`
      ),
      goals: all("SELECT name, target_sen AS targetSen, target_date AS targetDate, saved_sen AS savedSen, account_id AS accountId FROM goals WHERE user_id = ? ORDER BY id"),
      budgets: all("SELECT category, limit_sen AS limitSen FROM budgets WHERE user_id = ?"),
    };
    res.setHeader("Content-Disposition", `attachment; filename="jimatku-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(body);
  })
);

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Spreadsheet formula injection: a cell that starts with = + - @ is read as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// GET /api/data/transactions.csv — one row per transaction, for spreadsheets.
dataRouter.get(
  "/transactions.csv",
  asyncHandler(async (_req, res) => {
    const userId = currentUserId();
    const rows = feedItems(userId, { includeReceipts: false }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const head = ["Date", "Type", "Amount", "Currency", "Category", "Account", "To account", "Group", "Note"];
    const lines = [head.join(",")];
    for (const r of rows) {
      lines.push([r.date, r.type, (r.amountSen / 100).toFixed(2), r.accountCurrency ?? "", r.type === "transfer" ? "" : r.category, r.accountName, r.toAccountName ?? "", r.groupName ?? "", r.note].map(csvCell).join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="jimatku-transactions-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`﻿${lines.join("\r\n")}\r\n`);
  })
);

const sen = z.number().int().min(-100_000_000_000).max(100_000_000_000);
const importSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  currencies: z.array(z.object({ code: z.string().regex(/^[A-Z]{3}$/), rateToBase: z.number().positive() })).max(100).default([]),
  accounts: z
    .array(
      z.object({
        id: z.number().int(),
        name: z.string().trim().min(1).max(60),
        type: z.enum(["cash", "bank", "card", "savings", "outstanding", "prepaid", "investment"]),
        cardKind: z.enum(["credit", "debit"]).nullable().optional(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        openingSen: sen,
        creditLimitSen: z.number().int().min(0).nullable().optional(),
        color: z.string().max(20).nullable().optional(),
        note: z.string().max(200).nullable().optional(),
        archived: z.number().int().min(0).max(1).optional(),
      })
    )
    .max(200),
  categories: z.array(z.object({ key: z.string().min(1).max(60), name: z.string().trim().min(1).max(40), kind: z.enum(["expense", "income"]), builtin: z.number().optional(), color: z.string().max(20).nullable().optional() })).max(500).default([]),
  groups: z.array(z.object({ id: z.number().int(), name: z.string().trim().min(1).max(60), note: z.string().max(200).nullable().optional() })).max(500).default([]),
  transactions: z
    .array(
      z.object({
        type: z.enum(["expense", "income", "transfer"]),
        date: z.string().refine(isRealDate),
        amountSen: z.number().int().min(1).max(100_000_000_000),
        accountId: z.number().int(),
        toAccountId: z.number().int().nullable().optional(),
        toAmountSen: z.number().int().min(1).nullable().optional(),
        categoryKey: z.string().max(60).nullable().optional(),
        note: z.string().max(200).nullable().optional(),
        groupId: z.number().int().nullable().optional(),
      })
    )
    .max(50_000),
});

// POST /api/data/import — add what an export holds. Accounts and groups with the same name are reused,
// and a transaction that is already there (same date, type, amount, account and note) is skipped.
dataRouter.post(
  "/import",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const data = importSchema.parse(req.body ?? {});
    const base = baseCurrency(userId);
    const result = { accounts: 0, groups: 0, categories: 0, transactions: 0, skipped: 0 };

    db.transaction(() => {
      for (const c of data.currencies) {
        if (c.code !== base) db.prepare("INSERT INTO currencies (user_id, code, rate_to_base) VALUES (?, ?, ?) ON CONFLICT(user_id, code) DO NOTHING").run(userId, c.code, c.rateToBase);
      }
      for (const c of data.categories.filter((x) => !x.builtin)) {
        const info = db.prepare("INSERT OR IGNORE INTO categories (user_id, key, name, kind, builtin, color) VALUES (?, ?, ?, ?, 0, ?)").run(userId, c.key, c.name, c.kind, c.color ?? null);
        result.categories += info.changes;
      }
      const accountMap = new Map<number, number>();
      for (const a of data.accounts) {
        if (a.currency !== base && !db.prepare("SELECT 1 FROM currencies WHERE user_id = ? AND code = ?").get(userId, a.currency)) {
          throw Object.assign(new Error(`currency ${a.currency} is not in the file's currency list`), { status: 400 });
        }
        const found = db.prepare("SELECT id FROM accounts WHERE user_id = ? AND name = ? AND type = ? AND currency = ?").get(userId, a.name, a.type, a.currency) as { id: number } | undefined;
        if (found) {
          accountMap.set(a.id, found.id);
          continue;
        }
        const order = (db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM accounts WHERE user_id = ?").get(userId) as { n: number }).n;
        const info = db
          .prepare("INSERT INTO accounts (user_id, name, type, card_kind, currency, opening_sen, credit_limit_sen, color, note, archived, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(userId, a.name, a.type, a.type === "card" ? (a.cardKind ?? "debit") : null, a.currency, a.openingSen, a.creditLimitSen ?? null, a.color ?? null, a.note ?? null, a.archived ?? 0, order);
        accountMap.set(a.id, Number(info.lastInsertRowid));
        result.accounts++;
      }
      const groupMap = new Map<number, number>();
      for (const g of data.groups) {
        const found = db.prepare("SELECT id FROM tx_groups WHERE user_id = ? AND LOWER(name) = LOWER(?)").get(userId, g.name) as { id: number } | undefined;
        if (found) groupMap.set(g.id, found.id);
        else {
          groupMap.set(g.id, Number(db.prepare("INSERT INTO tx_groups (user_id, name, note) VALUES (?, ?, ?)").run(userId, g.name, g.note ?? null).lastInsertRowid));
          result.groups++;
        }
      }
      const kinds = new Map((db.prepare("SELECT key, kind FROM categories WHERE user_id = ?").all(userId) as { key: string; kind: string }[]).map((c) => [c.key, c.kind]));
      const exists = db.prepare("SELECT 1 FROM transactions WHERE user_id = ? AND date = ? AND type = ? AND amount_sen = ? AND account_id = ? AND COALESCE(note, '') = ? AND COALESCE(to_account_id, 0) = ?");
      const add = db.prepare("INSERT INTO transactions (user_id, type, date, amount_sen, account_id, to_account_id, to_amount_sen, category_key, note, group_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const t of data.transactions) {
        const accountId = accountMap.get(t.accountId);
        const toAccountId = t.toAccountId ? accountMap.get(t.toAccountId) : undefined;
        if (!accountId || (t.type === "transfer") !== (toAccountId !== undefined) || toAccountId === accountId) {
          result.skipped++;
          continue;
        }
        const note = t.note ?? "";
        if (exists.get(userId, t.date, t.type, t.amountSen, accountId, note, toAccountId ?? 0)) {
          result.skipped++;
          continue;
        }
        const category = t.type === "transfer" ? null : kinds.get(t.categoryKey ?? "") === t.type ? t.categoryKey! : t.type === "income" ? "other_income" : "other";
        add.run(userId, t.type, t.date, t.amountSen, accountId, toAccountId ?? null, t.type === "transfer" ? (t.toAmountSen ?? null) : null, category, note || null, t.groupId ? (groupMap.get(t.groupId) ?? null) : null);
        result.transactions++;
      }
    })();
    res.status(201).json(result);
  })
);
