/**
 * estimateTax: pure tax estimation for the v3 "Pay or refund?" screen.
 * No database, no I/O, no AI. Income − reliefs = chargeable → tax by band − rebate − zakat credit − PCB.
 */
import type { TaxFacts } from "../config/taxFacts.js";

export interface EstimateInputs {
  /** Employment income for the year (gross, from EA form or manual entry), sen. */
  employmentIncomeSen: number;
  /** EPF employee contributions for the year (from EA), sen. */
  epfSen: number;
  /** SOCSO + EIS for the year (from EA), sen. */
  socsoEisSen: number;
  /** Life insurance/takaful premiums for the year, sen. */
  lifeInsuranceSen: number;
  /** Receipt-based relief total already confirmed in the waterfall (Step 5), sen. */
  receiptReliefSen: number;
  /** PCB (monthly tax deduction) already paid for the year, sen. */
  pcbPaidSen: number;
  /** Zakat paid for the year (credit against tax, capped at tax due), sen. */
  zakatPaidSen: number;
}

export interface BandTax {
  fromSen: number;
  toSen: number | null;
  ratePercent: number;
  taxableSen: number;
  taxSen: number;
}

export interface EstimateResult {
  /** Total reliefs applied (automatic + EPF/SOCSO + insurance + receipts), sen. */
  reliefsSen: number;
  chargeableIncomeSen: number;
  bands: BandTax[];
  taxBeforeRebateSen: number;
  rebateSen: number;
  taxAfterRebateSen: number;
  /** Zakat credit applied (capped at tax due), sen. */
  zakatCreditSen: number;
  /** PCB already paid, sen. */
  pcbPaidSen: number;
  /** Tax left after the zakat credit and PCB; negative means a refund of overpaid PCB. */
  finalTaxSen: number;
  outcome: "refund" | "balanced" | "pay";
  /** The refund amount, or the balance still to pay; 0 when balanced. */
  amountSen: number;
  marginalRatePercent: number;
}

/** Tax on an amount using the marginal band table. Returns the per-band breakdown. */
export function taxByBand(
  bands: { fromSen: number; toSen: number | null; ratePercent: number }[],
  chargeableSen: number
): BandTax[] {
  const out: BandTax[] = [];
  for (const band of bands) {
    // Bands are inclusive ("5,001-20,000"), so the first taxable sen of a band is fromSen - 1.
    const lowerSen = band.fromSen === 0 ? 0 : band.fromSen - 1;
    const bandTop = band.toSen ?? Number.POSITIVE_INFINITY;
    if (chargeableSen <= lowerSen) break;
    const taxable = Math.min(chargeableSen, bandTop) - lowerSen;
    if (taxable <= 0) continue;
    out.push({
      fromSen: band.fromSen,
      toSen: band.toSen,
      ratePercent: band.ratePercent,
      taxableSen: taxable,
      taxSen: Math.round((taxable * band.ratePercent) / 100),
    });
  }
  return out;
}

export function marginalBandOf(
  bands: { fromSen: number; toSen: number | null; ratePercent: number }[],
  chargeableSen: number
): { ratePercent: number } | null {
  for (const band of bands) {
    const bandTop = band.toSen ?? Number.POSITIVE_INFINITY;
    if (chargeableSen >= band.fromSen && chargeableSen <= bandTop) return band;
  }
  return null;
}

export function estimateTax(facts: TaxFacts, inputs: EstimateInputs): EstimateResult {
  // EPF relief is capped at relief_epf_cap; EPF + life insurance together at the combined cap.
  const epfRelief = Math.min(inputs.epfSen, facts.reliefEpfCapSen);
  const lifeEpfRelief = Math.min(epfRelief + Math.min(inputs.lifeInsuranceSen, facts.reliefLifeCapSen), facts.reliefLifeEpfCombinedCapSen);
  const socsoEisRelief = Math.min(inputs.socsoEisSen, facts.reliefSocsoEisCapSen);
  const reliefsSen = facts.reliefSelfSen + lifeEpfRelief + socsoEisRelief + inputs.receiptReliefSen;

  const chargeableIncomeSen = Math.max(0, inputs.employmentIncomeSen - reliefsSen);
  const bands = taxByBand(facts.bands, chargeableIncomeSen);
  const taxBeforeRebateSen = bands.reduce((sum, b) => sum + b.taxSen, 0);

  const rebateEligible = chargeableIncomeSen <= facts.rebateMaxChargeableSen;
  const rebateSen = rebateEligible ? Math.min(facts.rebateSen, taxBeforeRebateSen) : 0;
  const taxAfterRebateSen = taxBeforeRebateSen - rebateSen;

  // Zakat is a credit capped at tax due; PCB is tax already paid, and overpayment is refunded.
  const zakatCreditSen = Math.min(inputs.zakatPaidSen, taxAfterRebateSen);
  const finalTaxSen = taxAfterRebateSen - zakatCreditSen - inputs.pcbPaidSen;
  const outcome = finalTaxSen < 0 ? "refund" : finalTaxSen === 0 ? "balanced" : "pay";
  const amountSen = Math.abs(finalTaxSen);
  const marginal = marginalBandOf(facts.bands, chargeableIncomeSen);

  return {
    reliefsSen,
    chargeableIncomeSen,
    bands,
    taxBeforeRebateSen,
    rebateSen,
    taxAfterRebateSen,
    zakatCreditSen,
    pcbPaidSen: inputs.pcbPaidSen,
    finalTaxSen,
    outcome,
    amountSen,
    marginalRatePercent: marginal?.ratePercent ?? 0,
  };
}
