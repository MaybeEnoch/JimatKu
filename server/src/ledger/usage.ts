import { db } from "../db/index.js";

export const activeClaimStatuses = ["pending", "submitted", "paid"] as const;

/**
 * Sum of active claim amounts per pool key, for one period.
 * The receipt being re-checked is excluded directly in the SQL.
 */
export function companyUsage(
  userId: number,
  periodKey: string,
  excludeReceiptId?: number
): Map<string, number> {
  return channelUsage("company", userId, periodKey, excludeReceiptId);
}

export function insuranceUsage(
  userId: number,
  periodKey: string,
  excludeReceiptId?: number
): Map<string, number> {
  return channelUsage("insurance", userId, periodKey, excludeReceiptId);
}

function channelUsage(
  channel: string,
  userId: number,
  periodKey: string,
  excludeReceiptId?: number
): Map<string, number> {
  const sql = `
    SELECT pool_key, SUM(amount_sen) AS used
    FROM claims
    WHERE user_id = ? AND channel = ? AND period_key = ? AND status IN ('pending','submitted','paid')
    ${excludeReceiptId !== undefined ? "AND receipt_id <> ?" : ""}
    GROUP BY pool_key`;
  const params: unknown[] = [userId, channel, periodKey];
  if (excludeReceiptId !== undefined) params.push(excludeReceiptId);
  const rows = db.prepare(sql).all(...params) as { pool_key: string; used: number }[];
  return new Map(rows.map((r) => [r.pool_key, r.used]));
}

/**
 * Tax relief usage per pool and per pool:item for a YA.
 * Returns keys like "MEDICAL" and "MEDICAL:DENTAL".
 */
export function reliefUsage(userId: number, ya: number, excludeReceiptId?: number): Map<string, number> {
  const sql = `
    SELECT pool_code, item_code, amount_sen
    FROM tax_relief_records
    WHERE user_id = ? AND ya = ? AND status <> 'cancelled'
    ${excludeReceiptId !== undefined ? "AND receipt_id <> ?" : ""}`;
  const params: unknown[] = [userId, ya];
  if (excludeReceiptId !== undefined) params.push(excludeReceiptId);
  const rows = db.prepare(sql).all(...params) as {
    pool_code: string;
    item_code: string;
    amount_sen: number;
  }[];
  const usage = new Map<string, number>();
  for (const r of rows) {
    const poolKey = r.pool_code;
    const itemKey = `${r.pool_code}:${r.item_code}`;
    usage.set(poolKey, (usage.get(poolKey) ?? 0) + r.amount_sen);
    usage.set(itemKey, (usage.get(itemKey) ?? 0) + r.amount_sen);
  }
  return usage;
}

/**
 * Count prior receipts with active claims for the same benefit + member within a
 * look-back window (frequency rules like "spectacles once per 2 years").
 * `sinceDate` is the inclusive start of the window.
 */
export function frequencyUsage(
  userId: number,
  benefitId: string,
  memberId: number,
  sinceDate: string,
  excludeReceiptId?: number
): number {
  const sql = `
    SELECT COUNT(DISTINCT c.receipt_id) AS n
    FROM claims c
    JOIN receipts r ON r.id = c.receipt_id
    WHERE c.user_id = ?
      AND c.benefit_id = ?
      AND c.member_id = ?
      AND c.status IN ('pending','submitted','paid')
      AND r.receipt_date >= ?
      ${excludeReceiptId !== undefined ? "AND c.receipt_id <> ?" : ""}`;
  const params: unknown[] = [userId, benefitId, memberId, sinceDate];
  if (excludeReceiptId !== undefined) params.push(excludeReceiptId);
  const row = db.prepare(sql).get(...params) as { n: number };
  return row.n;
}
