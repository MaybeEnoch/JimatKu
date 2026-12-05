import { CATEGORIES, type ClaimRow } from "./types.js";
import { db } from "./db/index.js";

/** Whole RM (accepts decimals) → integer sen. Throws on invalid input. */
export function rmToSen(rm: unknown): number {
  const n = Number(rm);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) {
    throw new Error(`invalid amount: ${JSON.stringify(rm)}`);
  }
  return Math.round(n * 100);
}

export function senToRm(sen: number): number {
  return Math.round(sen) / 100;
}

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Strict calendar-date validation (YYYY-MM-DD). */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidCategory(value: unknown): value is string {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}

export function nonEmptyString(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
}

/** JSON error body helper. */
export function jsonError(
  res: { status: (code: number) => { json: (body: unknown) => void } },
  message: string,
  code = 400
): void {
  res.status(code).json({ error: message });
}

/**
 * Shared usage computation: pending/submitted/paid claims only (rejected
 * never counts), scoped to the current period, grouped by the usage key.
 * The company channel keys by category (each has its own allocation);
 * the tax channel keys by shared limit_group (taxGroups) and by category
 * (taxCategories, for sub-limits inside a group).
 */
export function usageByChannel(userId: number, period: number): {
  company: Record<string, number>;
  insurance: Record<string, number>;
  taxGroups: Record<string, number>;
  taxCategories: Record<string, number>;
} {
  const rows = db
    .prepare(
      `SELECT c.channel, c.category, c.amount_sen, c.period, r.user_id
       FROM claims c JOIN receipts r ON r.id = c.receipt_id
       WHERE c.is_active = 1 AND c.status IN ('pending','submitted','paid')`
    )
    .all() as (Pick<ClaimRow, "channel" | "category" | "amount_sen" | "period"> & { user_id: number })[];

  const company: Record<string, number> = {};
  const insurance: Record<string, number> = {};
  const taxGroups: Record<string, number> = {};
  const taxCategories: Record<string, number> = {};

  // Map tax categories to their shared limit group using the period's rules.
  const relief = (db
    .prepare("SELECT category, limit_group FROM relief_rules WHERE period = ?")
    .all(period) as { category: string; limit_group: string }[]);
  const taxGroupFor = new Map(relief.map((r) => [r.category, r.limit_group]));

  for (const row of rows) {
    if (row.user_id !== userId) continue;
    if (row.channel === "company" && row.period === period) {
      company[row.category] = (company[row.category] ?? 0) + row.amount_sen;
    } else if (row.channel === "insurance") {
      // Insurance allocations are not period-scoped in seed data; count all active.
      insurance[row.category] = (insurance[row.category] ?? 0) + row.amount_sen;
    } else if (row.channel === "tax" && row.period === period) {
      const group = taxGroupFor.get(row.category) ?? row.category;
      taxGroups[group] = (taxGroups[group] ?? 0) + row.amount_sen;
      taxCategories[row.category] = (taxCategories[row.category] ?? 0) + row.amount_sen;
    }
  }
  return { company, insurance, taxGroups, taxCategories };
}
