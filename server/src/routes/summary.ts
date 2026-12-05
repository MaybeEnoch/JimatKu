import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { today } from "../lib/dates.js";
import type { CheckResult } from "../engine/index.js";

export const summaryRouter = Router();

/**
 * Totals for a year. Tax relief is never counted as money received.
 * reliefSen and estTaxSavedSen count confirmed relief only (entries with a receipt file);
 * relief from hand-added entries without one is possibleReliefSen, and those entries are
 * missingReceiptsCount.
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
    .all(DEFAULT_USER_ID, from, to) as { id: number; total_sen: number; file_id: string | null; result_json: string | null }[];
  let insurancePaysSen = 0;
  let companyPaysSen = 0;
  let outOfPocketSen = 0;
  let reliefSen = 0;
  let estTaxSavedSen = 0;
  let possibleReliefSen = 0;
  let missingReceiptsCount = 0;
  for (const r of receipts) {
    if (!r.result_json) continue;
    const c = JSON.parse(r.result_json) as CheckResult;
    insurancePaysSen += c.insurancePaysSen;
    companyPaysSen += c.companyPaysSen;
    outOfPocketSen += c.outOfPocketSen;
    if (r.file_id) {
      reliefSen += c.reliefSen;
      estTaxSavedSen += c.estTaxSavedSen;
    } else if (c.reliefSen > 0) {
      possibleReliefSen += c.reliefSen;
      missingReceiptsCount += 1;
    }
  }
  const claimSum = (statuses: string) =>
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(c.amount_sen), 0) AS s FROM claims c JOIN receipts r ON r.id = c.receipt_id
            WHERE c.user_id = ? AND c.status IN (${statuses}) AND r.receipt_date BETWEEN ? AND ?`
        )
        .get(DEFAULT_USER_ID, from, to) as { s: number }
    ).s;
  const needsReviewCount = (db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE user_id = ? AND status = 'needs_review'").get(DEFAULT_USER_ID) as { n: number }).n;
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
