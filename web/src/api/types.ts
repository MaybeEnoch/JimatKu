/**
 * Receipt check result types, mirrored from server/src/engine/types.ts.
 * Keep the two in step: the server writes these into check_results.result_json and
 * returns them from POST /api/receipts/:id/confirm and GET /api/receipts/:id (currentCheck).
 * Money is integer sen; dates are YYYY-MM-DD.
 */
import type { SourceCitation } from "./policyTypes";

export type ChannelStatus =
  | "claimable"
  | "not_covered"
  | "limit_reached"
  | "not_applicable"
  | "needs_review"
  | "deadline_passed"
  | "out_of_period"
  | "waiting_period"
  | "frequency_exceeded"
  | "locked";

export interface PerBenefit {
  benefitId: string;
  benefitName: string;
  amountSen: number;
  limitSen: number | null;
  remainingAfterSen: number | null;
  poolKey?: string;
  monthKey?: string;
  locked?: boolean;
}

export interface ChannelOutcome {
  status: ChannelStatus;
  amountSen: number;
  reason: string;
  deadline?: string;
  daysLeft?: number;
  benefitId?: string;
  benefitName?: string;
  limitSen?: number;
  remainingAfterSen?: number;
  perBenefit?: PerBenefit[];
  breakdown?: { eligibleSen: number; notCoveredSen: number; excessSen: number; copaySen: number; coInsuranceSen: number };
  citations: SourceCitation[];
}

export type TaxStatus = "eligible" | "limit_reached" | "needs_review" | "not_eligible" | "other_year";

export interface TaxItem {
  poolCode: string;
  poolName: string;
  itemCode: string;
  itemName: string;
  reliefSen: number;
  poolRemainingAfterSen: number;
  subRemainingAfterSen: number | null;
  reason: string;
  locked?: boolean;
}

export interface TaxOutcome {
  status: TaxStatus;
  reliefSen: number;
  estTaxSavedSen: number;
  reason: string;
  items: TaxItem[];
  expenseDeadline: string | null;
  filingNote: string | null;
  disclaimer: string | null;
}

export interface CheckLineItem {
  lineItemId: number;
  description: string;
  expenseType: string;
  amountSen: number;
  insuranceSen: number;
  companySen: number;
  netSen: number;
  reliefSen: number;
  notes: string[];
}

export interface CheckResult {
  receiptId: number;
  checkVersion: number;
  checkedAt: string;
  policyVersions: { company: number | null; insurance: number | null };
  reliefYa: number | null;
  order: ("insurance" | "company" | "tax")[];
  totalSen: number;
  insurancePaysSen: number;
  companyPaysSen: number;
  outOfPocketSen: number;
  reliefSen: number;
  estTaxSavedSen: number;
  channels: { insurance: ChannelOutcome; company: ChannelOutcome; tax: TaxOutcome };
  lineItems: CheckLineItem[];
  needsReview: { path: string; message: string }[];
  disclaimer: string;
}

