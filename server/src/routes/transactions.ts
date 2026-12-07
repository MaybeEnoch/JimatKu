/**
 * Transactions: expense (paid from an account), income (received into an account) and
 * transfer (from one account to another). The list also carries receipts that have no
 * transaction yet, so the Home feed shows everything in one place.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { isRealDate } from "../lib/dates.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { baseCurrency, feedItems, getTransaction, rateFor, toBase, type FeedItem } from "../finance/ledger.js";
import { suggestCategory } from "./importCsv.js";

export const transactionsRouter = Router();

const MAX_SEN = 100_000_000_000; // RM1 billion: only a typo guard
const csv = (v: unknown) =>
  typeof v === "string" && v !== "" ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined;

const listQuery = z.object({
  from: z.string().refine(isRealDate).optional(),
  to: z.string().refine(isRealDate).optional(),
  types: z.string().optional(),
  categories: z.string().optional(),
  accounts: z.string().optional(),
  groupId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(80).optional(),
});

export function parseFeedFilters(query: unknown) {
  const q = listQuery.parse(query);
  const types = csv(q.types);
  if (types?.some((t) => !["expense", "income", "transfer"].includes(t))) throw badRequest("bad_request", "unknown transaction type");
  const accountIds = csv(q.accounts)?.map(Number);
  if (accountIds?.some((n) => !Number.isInteger(n) || n < 1)) throw badRequest("bad_request", "bad account id");
  return { from: q.from, to: q.to, types, categories: csv(q.categories), accountIds, groupId: q.groupId, q: q.q };
}

/** Totals in the profile's base currency. Transfers between own accounts are not spending or earning. */
export function totalsOf(userId: number, items: FeedItem[]) {
  const base = baseCurrency(userId);
  let income = 0;
  let expense = 0;
  let transfer = 0;
  for (const i of items) {
    const v = toBase(userId, i.amountSen, i.accountCurrency ?? base, base);
    if (i.type === "income") income += v;
    else if (i.type === "expense") expense += v;
    else transfer += v;
  }
  return { incomeSen: income, expenseSen: expense, transferSen: transfer, netSen: income - expense, count: items.length };
}

// GET /api/transactions?from&to&types=expense,income&categories=food&accounts=1,2&groupId=&q=
transactionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const items = feedItems(userId, parseFeedFilters(req.query));
    res.json({ baseCurrency: baseCurrency(userId), items, totals: totalsOf(userId, items) });
  })
);

const body = z.object({
  type: z.enum(["expense", "income", "transfer"]),
  date: z.string().refine(isRealDate, "not a real calendar date"),
  amountSen: z.number().int().min(1).max(MAX_SEN),
  accountId: z.number().int().positive(),
  toAccountId: z.number().int().positive().nullable().optional(),
  toAmountSen: z.number().int().min(1).max(MAX_SEN).nullable().optional(),
  categoryKey: z.string().min(1).max(60).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
  groupId: z.number().int().positive().nullable().optional(),
  memberId: z.number().int().positive().nullable().optional(),
});
type Body = z.infer<typeof body>;

interface Resolved {
  type: Body["type"];
  date: string;
  amountSen: number;
  accountId: number;
  toAccountId: number | null;
  toAmountSen: number | null;
  categoryKey: string | null;
  note: string | null;
  groupId: number | null;
  memberId: number | null;
}

/** Check a full transaction against the profile's own accounts, categories, groups and members. */
export function resolve(userId: number, b: Body): Resolved {
  const account = db.prepare("SELECT id, currency, archived FROM accounts WHERE id = ? AND user_id = ?").get(b.accountId, userId) as
    | { id: number; currency: string; archived: number }
    | undefined;
  if (!account) throw notFound("account_not_found", "account not found");

  let toAccountId: number | null = null;
  let toAmountSen: number | null = null;
  if (b.type === "transfer") {
    if (!b.toAccountId) throw badRequest("to_account_required", "a transfer needs a destination account");
    if (b.toAccountId === b.accountId) throw badRequest("same_account", "pick two different accounts for a transfer");
    const to = db.prepare("SELECT id, currency FROM accounts WHERE id = ? AND user_id = ?").get(b.toAccountId, userId) as
      | { id: number; currency: string }
      | undefined;
    if (!to) throw notFound("account_not_found", "destination account not found");
    toAccountId = to.id;
    if (to.currency !== account.currency) {
      // Different currencies: what arrives is given, or converted at the saved rates.
      toAmountSen = b.toAmountSen ?? Math.max(1, Math.round((b.amountSen * rateFor(userId, account.currency)) / rateFor(userId, to.currency)));
    }
  } else if (b.toAccountId) {
    throw badRequest("to_account_unexpected", "only a transfer has a destination account");
  }

  let categoryKey: string | null = null;
  if (b.type !== "transfer") {
    const wanted = b.categoryKey ?? (b.type === "income" ? "other_income" : suggestCategory(b.note ?? ""));
    const cat = db.prepare("SELECT kind FROM categories WHERE user_id = ? AND key = ?").get(userId, wanted) as { kind: string } | undefined;
    if (!cat) {
      if (b.categoryKey) throw badRequest("unknown_category", "that category does not exist");
      categoryKey = b.type === "income" ? "other_income" : "other";
    } else if (cat.kind !== b.type) {
      throw badRequest("category_kind", `that is ${cat.kind === "income" ? "an income" : "an expense"} category`);
    } else {
      categoryKey = wanted;
    }
  }

  if (b.groupId && !db.prepare("SELECT 1 FROM tx_groups WHERE id = ? AND user_id = ?").get(b.groupId, userId)) throw notFound("group_not_found", "group not found");
  if (b.memberId && !db.prepare("SELECT 1 FROM family_members WHERE id = ? AND user_id = ?").get(b.memberId, userId)) throw notFound("member_not_found", "family member not found");

  return {
    type: b.type,
    date: b.date,
    amountSen: b.amountSen,
    accountId: b.accountId,
    toAccountId,
    toAmountSen,
    categoryKey,
    note: b.note?.trim() ? b.note.trim() : null,
    groupId: b.groupId ?? null,
    memberId: b.memberId ?? null,
  };
}

function insert(userId: number, r: Resolved, extra: { receiptId?: number } = {}): number {
  const info = db
    .prepare(
      `INSERT INTO transactions (user_id, type, date, amount_sen, account_id, to_account_id, to_amount_sen, category_key, note, group_id, member_id, receipt_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, r.type, r.date, r.amountSen, r.accountId, r.toAccountId, r.toAmountSen, r.categoryKey, r.note, r.groupId, r.memberId, extra.receiptId ?? null);
  return Number(info.lastInsertRowid);
}

transactionsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const id = insert(userId, resolve(userId, body.parse(req.body ?? {})));
    res.status(201).json(getTransaction(userId, id));
  })
);

// POST /api/transactions/from-receipt { receiptId, accountId } — pay a receipt from an account.
transactionsRouter.post(
  "/from-receipt",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const input = z.object({ receiptId: z.number().int().positive(), accountId: z.number().int().positive() }).parse(req.body ?? {});
    const r = db
      .prepare("SELECT id, receipt_date, total_sen, merchant_name, spending_category, patient_member_id FROM receipts WHERE id = ? AND user_id = ?")
      .get(input.receiptId, userId) as
      | { id: number; receipt_date: string | null; total_sen: number | null; merchant_name: string | null; spending_category: string | null; patient_member_id: number | null }
      | undefined;
    if (!r) throw notFound("not_found", "receipt not found");
    if (!r.receipt_date || !r.total_sen) throw conflict("receipt_incomplete", "the receipt needs a date and a total first");
    if (db.prepare("SELECT 1 FROM transactions WHERE receipt_id = ?").get(r.id)) throw conflict("already_linked", "this receipt already has a transaction");
    const resolved = resolve(userId, {
      type: "expense",
      date: r.receipt_date,
      amountSen: r.total_sen,
      accountId: input.accountId,
      categoryKey: r.spending_category && db.prepare("SELECT 1 FROM categories WHERE user_id = ? AND key = ? AND kind = 'expense'").get(userId, r.spending_category) ? r.spending_category : undefined,
      note: r.merchant_name,
      memberId: r.patient_member_id,
    });
    const id = insert(userId, resolved, { receiptId: r.id });
    res.status(201).json(getTransaction(userId, id));
  })
);

/** Accepts the feed's "t:12" form as well as a plain 12. */
const idOf = (raw: string) => {
  const id = Number(raw.replace(/^t:/, ""));
  if (!Number.isInteger(id) || id < 1) throw notFound("not_found", "transaction not found");
  return id;
};

const patchBody = body.partial().refine((b) => Object.keys(b).length > 0, "nothing to change");

transactionsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const id = idOf(req.params.id);
    const row = db.prepare("SELECT * FROM transactions WHERE id = ? AND user_id = ?").get(id, userId) as
      | { type: Body["type"]; date: string; amount_sen: number; account_id: number; to_account_id: number | null; to_amount_sen: number | null; category_key: string | null; note: string | null; group_id: number | null; member_id: number | null }
      | undefined;
    if (!row) throw notFound("not_found", "transaction not found");
    const patch = patchBody.parse(req.body ?? {});
    const type = patch.type ?? row.type;
    const merged: Body = {
      type,
      date: patch.date ?? row.date,
      amountSen: patch.amountSen ?? row.amount_sen,
      accountId: patch.accountId ?? row.account_id,
      toAccountId: type === "transfer" ? (patch.toAccountId === undefined ? row.to_account_id : patch.toAccountId) : null,
      // A changed amount or account re-derives what arrives; otherwise keep the stored value.
      toAmountSen: patch.toAmountSen === undefined && patch.amountSen === undefined && patch.accountId === undefined && patch.toAccountId === undefined ? row.to_amount_sen : patch.toAmountSen,
      // Switching between expense and income drops a category of the wrong kind.
      categoryKey: patch.categoryKey === undefined ? (type === row.type ? row.category_key : null) : patch.categoryKey,
      note: patch.note === undefined ? row.note : patch.note,
      groupId: patch.groupId === undefined ? row.group_id : patch.groupId,
      memberId: patch.memberId === undefined ? row.member_id : patch.memberId,
    };
    const r = resolve(userId, merged);
    db.prepare(
      `UPDATE transactions SET type = ?, date = ?, amount_sen = ?, account_id = ?, to_account_id = ?, to_amount_sen = ?, category_key = ?, note = ?, group_id = ?, member_id = ? WHERE id = ?`
    ).run(r.type, r.date, r.amountSen, r.accountId, r.toAccountId, r.toAmountSen, r.categoryKey, r.note, r.groupId, r.memberId, id);
    res.json(getTransaction(userId, id));
  })
);

transactionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = idOf(req.params.id);
    const info = db.prepare("DELETE FROM transactions WHERE id = ? AND user_id = ?").run(id, currentUserId());
    if (info.changes === 0) throw notFound("not_found", "transaction not found");
    res.json({ deleted: true, id });
  })
);
