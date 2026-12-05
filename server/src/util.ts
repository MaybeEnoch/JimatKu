import { CATEGORIES } from "./types.js";
import { db } from "./db/index.js";

/**
 * Strict money input: accepts only numbers or numeric strings with at most
 * two decimal places; converts to integer sen. Rejects booleans, arrays,
 * objects, negative/zero, sub-sen fractions, and out-of-range values.
 */
export function rmToSen(rm: unknown): number {
  let n: number;
  if (typeof rm === "number") {
    n = rm;
  } else if (typeof rm === "string" && /^-?\d+(\.\d{1,2})?$/.test(rm.trim())) {
    n = Number(rm.trim());
  } else {
    throw new Error(`invalid amount: ${JSON.stringify(rm)}`);
  }
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) {
    throw new Error(`invalid amount: ${JSON.stringify(rm)}`);
  }
  const sen = Math.round(n * 100);
  if (sen <= 0) {
    // e.g. 0.001 rounds to 0 sen
    throw new Error(`amount too small (sub-sen): ${JSON.stringify(rm)}`);
  }
  return sen;
}

export function senToRm(sen: number): number {
  return Math.round(sen) / 100;
}

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Strict calendar-date validation (YYYY-MM-DD): pattern + real date. */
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

/**
 * Strict confidence: a number in [0, 1] only — no string coercion.
 */
export function isValidConfidence(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Validate line items sent as RM amounts (parser output or a client edit).
 * Returns problems instead of throwing so each caller words its own error.
 */
export function validateItems(
  raw: unknown,
  defaultConfidence: number
): { items: { description: string; amount_sen: number; category: string; confidence: number }[]; problems: string[] } {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    return { items: [], problems: ["items must be a list of 1 to 50 lines"] };
  }
  const problems: string[] = [];
  const items = raw.map((it, i) => {
    const o = (it ?? {}) as Record<string, unknown>;
    const line = `line ${i + 1}`;
    const description = nonEmptyString(o.description, 200);
    if (!description) problems.push(`${line}: description missing or too long`);
    let amount_sen = 0;
    try {
      amount_sen = rmToSen(o.amount);
    } catch {
      problems.push(`${line}: amount must be a positive number with at most 2 decimals`);
    }
    const category = typeof o.category === "string" ? o.category.toLowerCase().trim() : "";
    if (!isValidCategory(category)) problems.push(`${line}: unknown category "${String(o.category)}"`);
    const confidence = o.confidence === undefined ? defaultConfidence : o.confidence;
    if (!isValidConfidence(confidence)) problems.push(`${line}: confidence must be a number in [0,1]`);
    return { description: description ?? "", amount_sen, category, confidence: confidence as number };
  });
  return { items, problems };
}

/** The category with the largest line-item total (ties: the first to appear). */
export function mainCategory(items: { amount_sen: number; category: string }[]): string {
  const totals = new Map<string, number>();
  for (const it of items) totals.set(it.category, (totals.get(it.category) ?? 0) + it.amount_sen);
  let best = items[0].category;
  for (const [category, total] of totals) if (total > totals.get(best)!) best = category;
  return best;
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
 * never counts), scoped to the given period, grouped by the usage key.
 * The company channel keys by category (each has its own allocation);
 * insurance keys by category within its period; the tax channel keys by
 * shared limit_group (taxGroups) and by category (taxCategories, for
 * sub-limits inside a group).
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
    .all() as { channel: string; category: string; amount_sen: number; period: number; user_id: number }[];

  const company: Record<string, number> = {};
  const insurance: Record<string, number> = {};
  const taxGroups: Record<string, number> = {};
  const taxCategories: Record<string, number> = {};

  // Map tax categories to their shared limit group using the period's rules.
  const relief = db
    .prepare("SELECT category, limit_group FROM relief_rules WHERE period = ?")
    .all(period) as { category: string; limit_group: string }[];
  const taxGroupFor = new Map(relief.map((r) => [r.category, r.limit_group]));

  for (const row of rows) {
    if (row.user_id !== userId) continue;
    if (row.channel === "company" && row.period === period) {
      company[row.category] = (company[row.category] ?? 0) + row.amount_sen;
    } else if (row.channel === "insurance" && row.period === period) {
      insurance[row.category] = (insurance[row.category] ?? 0) + row.amount_sen;
    } else if (row.channel === "tax" && row.period === period) {
      const group = taxGroupFor.get(row.category) ?? row.category;
      taxGroups[group] = (taxGroups[group] ?? 0) + row.amount_sen;
      taxCategories[row.category] = (taxCategories[row.category] ?? 0) + row.amount_sen;
    }
  }
  return { company, insurance, taxGroups, taxCategories };
}
