import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { conflict, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { accountsWithBalances, baseCurrency, isLiability, netAssets, toBase, type AccountWithBalance } from "../finance/ledger.js";

export const accountsRouter = Router();

const TYPES = ["cash", "bank", "card", "savings", "outstanding", "prepaid", "investment"] as const;
const currencyCode = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "a 3-letter currency code");

const accountApi = (a: AccountWithBalance, userId: number, base: string) => ({
  id: a.id,
  name: a.name,
  type: a.type,
  cardKind: a.card_kind,
  currency: a.currency,
  openingSen: a.opening_sen,
  balanceSen: a.balance_sen,
  baseBalanceSen: toBase(userId, a.balance_sen, a.currency, base),
  isLiability: isLiability(a),
  creditLimitSen: a.credit_limit_sen,
  // For a credit card: how much is still available to spend.
  availableCreditSen: a.type === "card" && a.card_kind === "credit" && a.credit_limit_sen != null ? a.credit_limit_sen + a.balance_sen : null,
  color: a.color,
  note: a.note,
  archived: a.archived === 1,
});

// GET /api/accounts -> accounts with live balances and the net-assets summary
accountsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const all = accountsWithBalances(userId, req.query.archived === "1");
    const base = baseCurrency(userId);
    res.json({
      accounts: all.map((a) => accountApi(a, userId, base)),
      // Net assets only counts accounts still in use.
      summary: netAssets(userId, all.filter((a) => a.archived === 0)),
    });
  })
);

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    type: z.enum(TYPES),
    cardKind: z.enum(["credit", "debit"]).optional(),
    currency: currencyCode.optional(),
    // Signed: negative = owed. The web app sends a negative number for a debt.
    openingSen: z.number().int().min(-10_000_000_000).max(10_000_000_000).optional(),
    creditLimitSen: z.number().int().min(0).nullable().optional(),
    color: z.string().max(20).nullable().optional(),
    note: z.string().max(200).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "card" && v.cardKind) ctx.addIssue({ code: "custom", message: "cardKind only applies to cards", path: ["cardKind"] });
  });

const ensureKnownCurrency = (userId: number, code: string) => {
  const base = baseCurrency(userId);
  if (code === base) return;
  if (!db.prepare("SELECT 1 FROM currencies WHERE user_id = ? AND code = ?").get(userId, code)) {
    throw conflict("unknown_currency", `add ${code} under Currencies (with its rate) before using it`);
  }
};

function getOwned(id: number): AccountWithBalance {
  const row = accountsWithBalances(currentUserId(), true).find((a) => a.id === id);
  if (!row) throw notFound("not_found", "account not found");
  return row;
}
const idOf = (raw: string) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw notFound("not_found", "account not found");
  return id;
};

accountsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const body = createSchema.parse(req.body ?? {});
    const currency = body.currency ?? baseCurrency(userId);
    ensureKnownCurrency(userId, currency);
    const order = (db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM accounts WHERE user_id = ?").get(userId) as { n: number }).n;
    const info = db
      .prepare(
        `INSERT INTO accounts (user_id, name, type, card_kind, currency, opening_sen, credit_limit_sen, color, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        body.name,
        body.type,
        body.type === "card" ? (body.cardKind ?? "debit") : null,
        currency,
        body.openingSen ?? 0,
        body.creditLimitSen ?? null,
        body.color ?? null,
        body.note ?? null,
        order
      );
    res.status(201).json(accountApi(getOwned(Number(info.lastInsertRowid)), userId, baseCurrency(userId)));
  })
);

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    type: z.enum(TYPES),
    cardKind: z.enum(["credit", "debit"]).nullable(),
    currency: currencyCode,
    openingSen: z.number().int().min(-10_000_000_000).max(10_000_000_000),
    creditLimitSen: z.number().int().min(0).nullable(),
    color: z.string().max(20).nullable(),
    note: z.string().max(200).nullable(),
    archived: z.boolean(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, "nothing to change");

accountsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const id = idOf(req.params.id);
    const cur = getOwned(id);
    const body = patchSchema.parse(req.body ?? {});
    const type = body.type ?? cur.type;
    const cardKind = type === "card" ? (body.cardKind ?? cur.card_kind ?? "debit") : null;
    const currency = body.currency ?? cur.currency;
    if (currency !== cur.currency) {
      ensureKnownCurrency(userId, currency);
      const used = db.prepare("SELECT 1 FROM transactions WHERE account_id = ? OR to_account_id = ? LIMIT 1").get(id, id);
      if (used) throw conflict("currency_locked", "this account already has transactions, so its currency cannot change");
    }
    db.prepare(
      `UPDATE accounts SET name = ?, type = ?, card_kind = ?, currency = ?, opening_sen = ?, credit_limit_sen = ?, color = ?, note = ?, archived = ? WHERE id = ?`
    ).run(
      body.name ?? cur.name,
      type,
      cardKind,
      currency,
      body.openingSen ?? cur.opening_sen,
      body.creditLimitSen === undefined ? cur.credit_limit_sen : body.creditLimitSen,
      body.color === undefined ? cur.color : body.color,
      body.note === undefined ? cur.note : body.note,
      body.archived === undefined ? cur.archived : body.archived ? 1 : 0,
      id
    );
    res.json(accountApi(getOwned(id), userId, baseCurrency(userId)));
  })
);

// DELETE /api/accounts/:id — only an account with no transactions; otherwise archive it.
accountsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = idOf(req.params.id);
    getOwned(id);
    if (
      db.prepare("SELECT 1 FROM transactions WHERE account_id = ? OR to_account_id = ? LIMIT 1").get(id, id) ||
      db.prepare("SELECT 1 FROM recurring_rules WHERE account_id = ? OR to_account_id = ? LIMIT 1").get(id, id) ||
      db.prepare("SELECT 1 FROM instalment_plans WHERE account_id = ? LIMIT 1").get(id)
    ) {
      throw conflict("account_in_use", "this account has transactions: archive it instead of deleting it");
    }
    db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
    res.json({ deleted: true, id });
  })
);
