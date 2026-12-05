import { Ledger } from "./allocate.js";
import { runCompany } from "./company.js";
import { runInsurance } from "./insurance.js";
import { runTax } from "./tax.js";
import type { ChannelOutcome, EngineInput, EngineOutput, PlannedClaim } from "./types.js";

const DEFAULT_DISCLAIMER =
  "Estimates for planning only, not tax or insurance advice. Your insurer and employer make the final decision.";

/**
 * Run insurance, company and tax in the order the handbook sets (tax is always last and
 * only sees what is still unpaid on each line item). Pure: same input, same output.
 */
export function runCheck(input: EngineInput): EngineOutput {
  const ledger = new Ledger(input.receipt.lineItems);
  const order: ("insurance" | "company" | "tax")[] =
    input.company?.config.coordination === "company_first" ? ["company", "insurance", "tax"] : ["insurance", "company", "tax"];

  let insurance: ChannelOutcome = { status: "not_applicable", amountSen: 0, reason: "", citations: [] };
  let company: ChannelOutcome = { status: "not_applicable", amountSen: 0, reason: "", citations: [] };
  const claims: PlannedClaim[] = [];
  for (const step of order) {
    if (step === "insurance") {
      const r = runInsurance(input, ledger);
      insurance = r.outcome;
      claims.push(...r.claims);
    } else if (step === "company") {
      const r = runCompany(input, ledger);
      company = r.outcome;
      claims.push(...r.claims);
    }
  }
  const tax = runTax(input, ledger);

  const items = input.receipt.lineItems;
  const sum = (m: Map<number, number>) => items.reduce((s, it) => s + (m.get(it.id) ?? 0), 0);
  const insurancePaysSen = sum(ledger.insurance);
  const companyPaysSen = sum(ledger.company);
  const outOfPocketSen = Math.max(0, input.receipt.totalSen - insurancePaysSen - companyPaysSen);

  const needsReview: { path: string; message: string }[] = [];
  if (insurance.status === "needs_review") needsReview.push({ path: "channels.insurance", message: insurance.reason });
  if (company.status === "needs_review") needsReview.push({ path: "channels.company", message: company.reason });
  if (tax.outcome.status === "needs_review") needsReview.push({ path: "channels.tax", message: tax.outcome.reason });

  return {
    result: {
      policyVersions: { company: input.company?.versionId ?? null, insurance: input.insurance?.versionId ?? null },
      reliefYa: input.reliefTable && tax.outcome.status !== "other_year" ? input.reliefTable.yearOfAssessment : null,
      order,
      totalSen: input.receipt.totalSen,
      insurancePaysSen,
      companyPaysSen,
      outOfPocketSen,
      reliefSen: tax.outcome.reliefSen,
      estTaxSavedSen: tax.outcome.estTaxSavedSen,
      channels: { insurance, company, tax: tax.outcome },
      lineItems: items.map((it) => ({
        lineItemId: it.id,
        description: it.description,
        expenseType: it.expenseType,
        amountSen: it.amountSen,
        insuranceSen: ledger.insurance.get(it.id) ?? 0,
        companySen: ledger.company.get(it.id) ?? 0,
        netSen: ledger.left(it.id),
        reliefSen: ledger.relief.get(it.id) ?? 0,
        notes: ledger.notes.get(it.id) ?? [],
      })),
      needsReview,
      disclaimer: input.reliefTable?.disclaimer ?? DEFAULT_DISCLAIMER,
    },
    claims,
    reliefs: tax.reliefs,
  };
}
