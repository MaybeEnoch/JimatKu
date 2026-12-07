import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { getTaxFacts } from "../config/taxFacts.js";
import { getReliefTable, marginalTaxRatePercent } from "../config/reliefs.js";
import { estimateTax } from "../engine/estimateTax.js";

/** Tax reduction using the same confirmed EA and rules as the annual estimate.
 * Without an EA, retain the explicitly configured profile-rate approximation. */
export function taxSaving(ya: number, reliefSen: number, receiptId?: number): number {
  const facts = getTaxFacts();
  const ea = db.prepare("SELECT * FROM ea_records WHERE user_id = ? AND ya = ? ORDER BY id DESC LIMIT 1").get(currentUserId(), ya) as Record<string, number> | undefined;
  if (ea && facts?.taxYear === ya) {
    const otherRelief = receiptId == null ? 0 : (db.prepare(`SELECT COALESCE(SUM(amount_sen), 0) AS total FROM tax_relief_records
      WHERE user_id = ? AND ya = ? AND status <> 'cancelled' AND receipt_id <> ?`).get(currentUserId(), ya, receiptId) as { total: number }).total;
    const inputs = {
      employmentIncomeSen: ea.gross_salary_sen + ea.bonus_sen + ea.allowances_sen + ea.other_income_sen,
      epfSen: ea.epf_employee_sen, socsoEisSen: ea.socso_sen + ea.eis_sen, lifeInsuranceSen: 0,
      pcbPaidSen: ea.pcb_paid_sen, zakatPaidSen: ea.zakat_paid_sen, receiptReliefSen: otherRelief,
    };
    return Math.max(0, estimateTax(facts, inputs).finalTaxSen - estimateTax(facts, { ...inputs, receiptReliefSen: otherRelief + reliefSen }).finalTaxSen);
  }
  const user = db.prepare("SELECT est_annual_chargeable_income_sen AS income FROM users WHERE id = ?").get(currentUserId()) as { income: number };
  const table = getReliefTable(ya);
  return Math.floor(reliefSen * (table ? marginalTaxRatePercent(table, user.income) : 0) / 100);
}
