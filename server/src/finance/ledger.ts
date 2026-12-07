/**
 * The money ledger: accounts with balances, net assets, and the unified feed of
 * transactions (plus checked/unchecked receipts that have no transaction yet).
 *
 * Balance of an account = opening + income - expenses - transfers out + transfers in.
 * A debt (credit card, outstanding balance) is simply a negative balance, so net assets
 * is the plain sum of every account converted to the profile's base currency.
 */
import { db } from "../db/index.js";
import { materialiseDue } from "./schedule.js";

export type AccountType = "cash" | "bank" | "card" | "savings" | "outstanding" | "prepaid" | "investment";

export interface AccountRow {
  id: number;
  name: string;
  type: AccountType;
  card_kind: "credit" | "debit" | null;
  currency: string;
  opening_sen: number;
  credit_limit_sen: number | null;
  color: string | null;
  note: string | null;
  archived: number;
  sort_order: number;
  created_at: string;
}

export const isLiability = (a: Pick<AccountRow, "type" | "card_kind">): boolean =>
  a.type === "outstanding" || (a.type === "card" && a.card_kind === "credit");

export function baseCurrency(userId: number): string {
  return (db.prepare("SELECT base_currency FROM users WHERE id = ?").get(userId) as { base_currency: string } | undefined)?.base_currency ?? "MYR";
}

/** Base-currency value of one unit of `code` (1 for the base currency, or one with no rate set). */
export function rateFor(userId: number, code: string, base = baseCurrency(userId)): number {
  if (code === base) return 1;
  const row = db.prepare("SELECT rate_to_base FROM currencies WHERE user_id = ? AND code = ?").get(userId, code) as { rate_to_base: number } | undefined;
  return row?.rate_to_base ?? 1;
}

export const toBase = (userId: number, sen: number, code: string, base = baseCurrency(userId)): number =>
  Math.round(sen * rateFor(userId, code, base));

export interface AccountWithBalance extends AccountRow {
  balance_sen: number;
}

export function accountsWithBalances(userId: number, includeArchived = false): AccountWithBalance[] {
  materialiseDue(userId);
  return db
    .prepare(
      `SELECT a.*,
         a.opening_sen
         + COALESCE((SELECT SUM(amount_sen) FROM transactions t WHERE t.account_id = a.id AND t.type = 'income'), 0)
         - COALESCE((SELECT SUM(amount_sen) FROM transactions t WHERE t.account_id = a.id AND t.type IN ('expense','transfer')), 0)
         + COALESCE((SELECT SUM(COALESCE(to_amount_sen, amount_sen)) FROM transactions t WHERE t.to_account_id = a.id AND t.type = 'transfer'), 0)
         AS balance_sen
       FROM accounts a
       WHERE a.user_id = ? ${includeArchived ? "" : "AND a.archived = 0"}
       ORDER BY a.archived, a.sort_order, a.id`
    )
    .all(userId) as AccountWithBalance[];
}

export function netAssets(userId: number, accounts = accountsWithBalances(userId)) {
  const base = baseCurrency(userId);
  let assets = 0;
  let liabilities = 0;
  for (const a of accounts) {
    const value = toBase(userId, a.balance_sen, a.currency, base);
    if (isLiability(a)) liabilities += -value;
    else assets += value;
  }
  return { baseCurrency: base, assetsSen: assets, liabilitiesSen: liabilities, netSen: assets - liabilities };
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

export interface FeedFilters {
  from?: string;
  to?: string;
  types?: string[];
  categories?: string[];
  accountIds?: number[];
  groupId?: number;
  q?: string;
  /** Include receipts that have no transaction yet (as expenses without an account). Default true. */
  includeReceipts?: boolean;
}

export interface FeedItem {
  id: string; // "t:12" or "r:5"
  kind: "transaction" | "receipt";
  type: "expense" | "income" | "transfer";
  date: string;
  amountSen: number;
  toAmountSen: number | null;
  category: string;
  note: string;
  accountId: number | null;
  accountName: string | null;
  accountCurrency: string | null;
  toAccountId: number | null;
  toAccountName: string | null;
  groupId: number | null;
  groupName: string | null;
  receiptId: number | null;
  recurringId: number | null;
  instalmentId: number | null;
}

interface TxJoined {
  id: number;
  type: FeedItem["type"];
  date: string;
  amount_sen: number;
  to_amount_sen: number | null;
  category_key: string | null;
  note: string | null;
  account_id: number;
  account_name: string;
  account_currency: string;
  to_account_id: number | null;
  to_account_name: string | null;
  group_id: number | null;
  group_name: string | null;
  receipt_id: number | null;
  recurring_id: number | null;
  instalment_id: number | null;
}

const TX_SELECT = `
  SELECT t.id, t.type, t.date, t.amount_sen, t.to_amount_sen, t.category_key, t.note,
         t.account_id, a.name AS account_name, a.currency AS account_currency,
         t.to_account_id, ta.name AS to_account_name,
         t.group_id, g.name AS group_name, t.receipt_id, t.recurring_id, t.instalment_id
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts ta ON ta.id = t.to_account_id
    LEFT JOIN tx_groups g ON g.id = t.group_id`;

const txItem = (r: TxJoined): FeedItem => ({
  id: `t:${r.id}`,
  kind: "transaction",
  type: r.type,
  date: r.date,
  amountSen: r.amount_sen,
  toAmountSen: r.to_amount_sen,
  category: r.type === "transfer" ? "transfer" : (r.category_key ?? "uncategorised"),
  note: r.note ?? "",
  accountId: r.account_id,
  accountName: r.account_name,
  accountCurrency: r.account_currency,
  toAccountId: r.to_account_id,
  toAccountName: r.to_account_name,
  groupId: r.group_id,
  groupName: r.group_name,
  receiptId: r.receipt_id,
  recurringId: r.recurring_id,
  instalmentId: r.instalment_id,
});

export function getTransaction(userId: number, id: number): FeedItem | null {
  const row = db.prepare(`${TX_SELECT} WHERE t.user_id = ? AND t.id = ?`).get(userId, id) as TxJoined | undefined;
  return row ? txItem(row) : null;
}

export function feedItems(userId: number, f: FeedFilters = {}): FeedItem[] {
  materialiseDue(userId);
  const where = ["t.user_id = ?"];
  const params: unknown[] = [userId];
  if (f.from) (where.push("t.date >= ?"), params.push(f.from));
  if (f.to) (where.push("t.date <= ?"), params.push(f.to));
  if (f.types?.length) (where.push(`t.type IN (${f.types.map(() => "?").join(",")})`), params.push(...f.types));
  if (f.categories?.length) {
    // A transfer has no category: it only matches when no category filter is set.
    where.push(`t.type != 'transfer' AND COALESCE(t.category_key, 'uncategorised') IN (${f.categories.map(() => "?").join(",")})`);
    params.push(...f.categories);
  }
  if (f.accountIds?.length) {
    const ph = f.accountIds.map(() => "?").join(",");
    where.push(`(t.account_id IN (${ph}) OR t.to_account_id IN (${ph}))`);
    params.push(...f.accountIds, ...f.accountIds);
  }
  if (f.groupId) (where.push("t.group_id = ?"), params.push(f.groupId));
  if (f.q) (where.push("LOWER(COALESCE(t.note, '')) LIKE ?"), params.push(`%${f.q.toLowerCase()}%`));

  const items = (db.prepare(`${TX_SELECT} WHERE ${where.join(" AND ")}`).all(...params) as TxJoined[]).map(txItem);

  // Receipts that have no transaction yet show up as expenses without an account.
  const receiptsWanted =
    f.includeReceipts !== false && !f.accountIds?.length && !f.groupId && (!f.types?.length || f.types.includes("expense"));
  if (receiptsWanted) {
    const rw = ["r.user_id = ?", "r.status IN ('needs_review','ready','checked')", "r.receipt_date IS NOT NULL", "r.total_sen > 0",
      "NOT EXISTS (SELECT 1 FROM transactions t WHERE t.receipt_id = r.id)"];
    const rp: unknown[] = [userId];
    if (f.from) (rw.push("r.receipt_date >= ?"), rp.push(f.from));
    if (f.to) (rw.push("r.receipt_date <= ?"), rp.push(f.to));
    if (f.categories?.length) (rw.push(`COALESCE(r.spending_category, 'uncategorised') IN (${f.categories.map(() => "?").join(",")})`), rp.push(...f.categories));
    if (f.q) (rw.push("LOWER(COALESCE(r.merchant_name, '')) LIKE ?"), rp.push(`%${f.q.toLowerCase()}%`));
    const rows = db
      .prepare(`SELECT r.id, r.receipt_date, r.total_sen, r.merchant_name, r.spending_category FROM receipts r WHERE ${rw.join(" AND ")}`)
      .all(...rp) as { id: number; receipt_date: string; total_sen: number; merchant_name: string | null; spending_category: string | null }[];
    for (const r of rows) {
      items.push({
        id: `r:${r.id}`,
        kind: "receipt",
        type: "expense",
        date: r.receipt_date,
        amountSen: r.total_sen,
        toAmountSen: null,
        category: r.spending_category ?? "uncategorised",
        note: r.merchant_name ?? "",
        accountId: null,
        accountName: null,
        accountCurrency: null,
        toAccountId: null,
        toAccountName: null,
        groupId: null,
        groupName: null,
        receiptId: r.id,
        recurringId: null,
        instalmentId: null,
      });
    }
  }

  return items.sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
}
