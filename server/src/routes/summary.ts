import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { getReliefTable, marginalTaxRatePercent } from "../config/reliefs.js";
import type { CheckResult } from "../engine/index.js";

export const summaryRouter = Router();

/**
 * Totals for a year. Tax relief is never counted as money received.
 * reliefSen and estTaxSavedSen are derived from the current tax_relief_records (the same
 * authoritative records the balances page uses), so cancelling or filing a record is
 * reflected here too; a receipt's saved check JSON may be older than its relief lifecycle.
 * Relief from hand-added entries without a receipt file is possibleReliefSen, and those
 * entries are missingReceiptsCount.
 */
summaryRouter.get("/", (req, res) => {
  const { year } = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query);
  const y = year ?? Number(today().slice(0, 4));
  const from = `${y}-01-01`;
  const to = `${y}-12-31`;
  const receipts = db
    .prepare(
      `SELECT r.id, r.total_sen, r.file_id, cr.result_json FROM receipts r LEFT JOIN check_results cr ON cr.id = r.current_check_id
        WHERE r.user_id = ? AND r.receipt_date BETWEEN ? AND ? AND r.status IN ('needs_review','ready','checked')`
    )
    .all(currentUserId(), from, to) as { id: number; total_sen: number; file_id: string | null; result_json: string | null }[];
  let insurancePaysSen = 0;
  let companyPaysSen = 0;
  let outOfPocketSen = 0;
  const reliefReceiptIds = new Set<number>();
  const possibleReliefReceiptIds = new Set<number>();
  for (const r of receipts) {
    if (!r.result_json) continue;
    const c = JSON.parse(r.result_json) as CheckResult;
    insurancePaysSen += c.insurancePaysSen;
    companyPaysSen += c.companyPaysSen;
    outOfPocketSen += c.outOfPocketSen;
    if (c.reliefSen > 0) {
      if (r.file_id) reliefReceiptIds.add(r.id);
      else possibleReliefReceiptIds.add(r.id);
    }
  }
  // Current relief from the records themselves (kept, filed or planned), scoped to the
  // same year and the same confirmed/possible split as the balances page.
  const reliefRows = db
    .prepare(
      `SELECT t.receipt_id, t.amount_sen, r.file_id FROM tax_relief_records t JOIN receipts r ON r.id = t.receipt_id
        WHERE t.user_id = ? AND t.ya = ? AND t.status <> 'cancelled'`
    )
    .all(currentUserId(), y) as { receipt_id: number; amount_sen: number; file_id: string | null }[];
  let reliefSen = 0;
  let possibleReliefSen = 0;
  for (const t of reliefRows) {
    if (t.file_id) reliefSen += t.amount_sen;
    else possibleReliefSen += t.amount_sen;
  }
  const missingReceiptsCount = possibleReliefReceiptIds.size;
  const table = getReliefTable(y);
  const income = (db.prepare("SELECT est_annual_chargeable_income_sen AS i FROM users WHERE id = ?").get(currentUserId()) as { i: number }).i;
  const rate = table ? marginalTaxRatePercent(table, income) : 0;
  const estTaxSavedSen = Math.floor((reliefSen * rate) / 100);
  const claimSum = (statuses: string) =>
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(c.amount_sen), 0) AS s FROM claims c JOIN receipts r ON r.id = c.receipt_id
            WHERE c.user_id = ? AND c.status IN (${statuses}) AND r.receipt_date BETWEEN ? AND ?`
        )
        .get(currentUserId(), from, to) as { s: number }
    ).s;
  const needsReviewCount = (db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE user_id = ? AND status = 'needs_review'").get(currentUserId()) as { n: number }).n;
  res.json({
    year: y,
    receiptsCount: receipts.length,
    totalSpentSen: receipts.reduce((s, r) => s + r.total_sen, 0),
    insurancePaysSen,
    companyPaysSen,
    receivedSen: claimSum("'paid'"),
    pendingClaimsSen: claimSum("'pending','submitted'"),
    outOfPocketSen,
    reliefSen,
    estTaxSavedSen,
    possibleReliefSen,
    missingReceiptsCount,
    needsReviewCount,
  });
});
