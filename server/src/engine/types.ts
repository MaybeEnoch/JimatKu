/**
 * Types for the three-channel engine (insurance, company, tax).
 * The engine is pure: no database, no I/O, no clock. The route builds an EngineInput.
 */
import {
  EXPENSE_TYPES,
  type CompanyPolicy,
  type DocumentType,
  type ExpenseType,
  type InsurancePolicy,
  type LineItemFlags,
  type Relationship,
  type SourceCitation,
} from "../config/policyTypes.js";
import type { ReliefTable } from "../config/reliefs.js";

/** Every type from gp_consultation to fertility_treatment in the taxonomy order. */
export const MEDICAL_EXPENSE_TYPES: ReadonlySet<ExpenseType> = new Set(
  EXPENSE_TYPES.slice(EXPENSE_TYPES.indexOf("gp_consultation"), EXPENSE_TYPES.indexOf("fertility_treatment") + 1)
);

export interface EngineLineItem {
  id: number;
  description: string;
  quantity: number;
  unitPriceSen: number;
  amountSen: number;
  expenseType: ExpenseType;
  flags: LineItemFlags;
}

export interface EngineReceipt {
  id: number;
  documentType: DocumentType | null;
  date: string;
  dischargeDate: string | null;
  diagnosis: string | null;
  totalSen: number;
  preApprovalConfirmed: boolean;
  lineItems: EngineLineItem[];
}

export interface EngineMember {
  id: number;
  name: string;
  aliases: string[];
  relationship: Relationship;
  dob: string;
  isStudying: boolean;
}

export interface EngineProfile {
  employmentType: string;
  employmentStartDate: string | null;
  marginalTaxRatePercent: number;
}

/** Usage by OTHER receipts (this receipt excluded), for the periods this receipt falls in. */
export interface UsageSnapshot {
  /** company pool key -> used sen in the benefit year */
  company: Record<string, number>;
  /** `${poolKey}|${YYYY-MM}` -> used sen */
  companyMonth: Record<string, number>;
  /** benefitId -> member ids with active claims on it in the benefit year */
  companyMembers: Record<string, number[]>;
  /** `${benefitId}#${ruleIndex}` -> earlier receipts that used the rule for this member */
  frequency: Record<string, number>;
  /** insurance pool key -> used sen in the policy year */
  insurance: Record<string, number>;
  /** insurer payouts for this member in the policy year */
  insuranceOverallUsed: number;
  /** co-insurance this member already bore in the policy year */
  coInsuranceUsed: number;
  /** relief usage: "POOL" and "POOL:ITEM" -> sen */
  relief: Record<string, number>;
}

export const emptyUsage = (): UsageSnapshot => ({
  company: {},
  companyMonth: {},
  companyMembers: {},
  frequency: {},
  insurance: {},
  insuranceOverallUsed: 0,
  coInsuranceUsed: 0,
  relief: {},
});

export interface LockedClaim {
  channel: "company" | "insurance";
  benefitId: string | null;
  amountSen: number;
  insuredShareSen: number;
  status: "submitted" | "paid";
  submittedAt: string | null;
  poolKey: string;
  /** Original payments, retained when another benefit is re-checked. */
  allocations?: { lineItemId: number; benefitId: string; amountSen: number }[];
}

export interface LockedRelief {
  poolCode: string;
  itemCode: string;
  amountSen: number;
  status: "kept" | "filed";
}

export interface EngineInput {
  receipt: EngineReceipt;
  member: EngineMember;
  company: { versionId: number; config: CompanyPolicy } | null;
  insurance: { versionId: number; config: InsurancePolicy } | null;
  reliefTable: ReliefTable | null;
  profile: EngineProfile;
  today: string;
  usage: UsageSnapshot;
  lockedClaims: LockedClaim[];
  lockedReliefs: LockedRelief[];
}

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
  lockedReliefConflicts?: { poolCode: string; itemCode: string; reliefSen: number; availableSen: number }[];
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
  insuranceBenefitId?: string;
  companySen: number;
  companyBenefitId?: string;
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

/** A claim the route should create or update (pending) after a check. */
export interface PlannedClaim {
  channel: "company" | "insurance";
  benefitId: string;
  amountSen: number;
  poolKey: string;
  periodKey: string;
  monthKey: string | null;
  deadline: string;
  insuredShareSen: number;
  policyVersionId: number;
}

/** A tax relief record the route should create or update (planned) after a check. */
export interface PlannedRelief {
  ya: number;
  poolCode: string;
  itemCode: string;
  amountSen: number;
}

export interface EngineOutput {
  result: Omit<CheckResult, "receiptId" | "checkVersion" | "checkedAt">;
  claims: PlannedClaim[];
  reliefs: PlannedRelief[];
}
