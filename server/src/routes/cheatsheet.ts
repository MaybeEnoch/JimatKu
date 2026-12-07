/**
 * Filing-day cheat sheet (proposal 6.3): ordered values in the order the official
 * form asks. Deterministic code only — same inputs as the estimate, so the cheat
 * sheet always agrees with the "Pay or refund?" screen.
 */
import { Router } from "express";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { getTaxFacts, getTaxFactsFile } from "../config/taxFacts.js";
import { estimateTax } from "../engine/estimateTax.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { unprocessable } from "../lib/errors.js";

export const cheatsheetRouter = Router();

interface EaRow {
  ya: number;
  employer_name: string | null;
  gross_salary_sen: number;
  bonus_sen: number;
  allowances_sen: number;
  other_income_sen: number;
  epf_employee_sen: number;
  socso_sen: number;
  eis_sen: number;
  pcb_paid_sen: number;
  zakat_paid_sen: number;
}

/** Receipt-based relief total for the YA, from the waterfall's tax_relief_records.
 * proven: only entries whose receipt has an image attached; unproven: hand-added
 * entries still waiting for their receipt (no file). */
function receiptReliefSplit(ya: number): { provenSen: number; unprovenSen: number } {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(tr.amount_sen), 0) AS total,
              COALESCE(SUM(CASE WHEN r.file_id IS NOT NULL THEN tr.amount_sen ELSE 0 END), 0) AS proven
         FROM tax_relief_records tr JOIN receipts r ON r.id = tr.receipt_id
        WHERE tr.user_id = ? AND tr.ya = ? AND tr.status IN ('planned','kept','filed')`
    )
    .get(currentUserId(), ya) as { total: number; proven: number };
  return { provenSen: row.proven, unprovenSen: row.total - row.proven };
}

/** Receipt-based relief total for the YA, from the waterfall's tax_relief_records. */
function receiptReliefSen(ya: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_sen), 0) AS total FROM tax_relief_records
       WHERE user_id = ? AND ya = ? AND status IN ('planned','kept','filed')`
    )
    .get(currentUserId(), ya) as { total: number };
  return row.total;
}

// GET /api/tax/cheatsheet — ordered values for filing day.
cheatsheetRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const facts = getTaxFacts();
    const file = getTaxFactsFile();
    if (!facts || !file) throw unprocessable("facts_unavailable", "config/tax_facts.json failed to load");

    if (req.query.ya != null && Number(req.query.ya) !== facts.taxYear) throw unprocessable("unsupported_year", "tax rules are not available for this year");
    const ea = db
      .prepare("SELECT * FROM ea_records WHERE user_id = ? AND ya = ? ORDER BY id DESC LIMIT 1")
      .get(currentUserId(), facts.taxYear) as EaRow | undefined;
    const ya = ea?.ya ?? facts.taxYear;

    const employmentIncomeSen = ea
      ? ea.gross_salary_sen + ea.bonus_sen + ea.allowances_sen + ea.other_income_sen
      : 0;
    const receiptRelief = receiptReliefSen(ya);
    const split = receiptReliefSplit(ya);
    const result = estimateTax(facts, {
      employmentIncomeSen,
      epfSen: ea?.epf_employee_sen ?? 0,
      socsoEisSen: ea ? ea.socso_sen + ea.eis_sen : 0,
      lifeInsuranceSen: 0,
      receiptReliefSen: receiptRelief,
      pcbPaidSen: ea?.pcb_paid_sen ?? 0,
      zakatPaidSen: ea?.zakat_paid_sen ?? 0,
    });
    // Safe estimate: only relief the user can actually prove with a receipt image.
    const safeResult = estimateTax(facts, {
      employmentIncomeSen,
      epfSen: ea?.epf_employee_sen ?? 0,
      socsoEisSen: ea ? ea.socso_sen + ea.eis_sen : 0,
      lifeInsuranceSen: 0,
      receiptReliefSen: split.provenSen,
      pcbPaidSen: ea?.pcb_paid_sen ?? 0,
      zakatPaidSen: ea?.zakat_paid_sen ?? 0,
    });

    // Ordered the way the official form asks (employment income section first, then
    // payments, then reliefs, then the computed result). Field ids match EA/form names.
    const items = [
      { id: "employment_income", valueSen: employmentIncomeSen },
      { id: "epf_employee", valueSen: ea?.epf_employee_sen ?? 0 },
      { id: "socso", valueSen: ea?.socso_sen ?? 0 },
      { id: "eis", valueSen: ea?.eis_sen ?? 0 },
      { id: "pcb_paid", valueSen: ea?.pcb_paid_sen ?? 0 },
      { id: "zakat_paid", valueSen: ea?.zakat_paid_sen ?? 0 },
      { id: "self_relief", valueSen: facts.reliefSelfSen },
      { id: "life_epf_relief", valueSen: Math.min((ea?.epf_employee_sen ?? 0), facts.reliefEpfCapSen) },
      { id: "socso_eis_relief", valueSen: Math.min((ea?.socso_sen ?? 0) + (ea?.eis_sen ?? 0), facts.reliefSocsoEisCapSen) },
      { id: "receipt_relief", valueSen: receiptRelief },
      { id: "chargeable_income", valueSen: result.chargeableIncomeSen },
      { id: "tax_after_rebate", valueSen: result.taxAfterRebateSen },
      { id: "balance_or_refund", valueSen: result.finalTaxSen },
    ].map((item) => ({ ...item, formField: FORM_FIELDS[item.id] ?? null }));

    res.json({
      ya,
      hasEa: Boolean(ea),
      employerName: ea?.employer_name ?? null,
      items,
      outcome: result.outcome,
      amountSen: result.amountSen,
      estimate: result,
      safeEstimate: {
        outcome: safeResult.outcome,
        amountSen: safeResult.amountSen,
        provenReliefSen: split.provenSen,
        unprovenReliefSen: split.unprovenSen,
        fullOutcome: result.outcome,
        fullAmountSen: result.amountSen,
      },
      practiceMode: "Practice list, not MyTax.",
      disclaimer: "Estimate only, not tax advice. Check with LHDN.",
    });
  })
);

/** Section names to check against the real e-Filing screens (unverified). */
const FORM_FIELDS: Record<string, string | null> = {
  employment_income: "Employment income",
  epf_employee: "EPF (employee)",
  socso: "SOCSO",
  eis: "EIS",
  pcb_paid: "PCB/MTD paid",
  zakat_paid: "Zakat paid",
  self_relief: "Individual relief",
  life_epf_relief: "Life insurance + EPF relief",
  socso_eis_relief: "SOCSO/EIS relief",
  receipt_relief: "Receipt-based reliefs",
  chargeable_income: "Chargeable income",
  tax_after_rebate: "Tax after rebate",
  balance_or_refund: "Balance / refund",
};
