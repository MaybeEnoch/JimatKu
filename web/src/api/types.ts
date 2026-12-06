/**
 * Receipt check result types, mirrored from server/src/engine/types.ts.
 * Keep the two in step: the server writes these into check_results.result_json and
 * returns them from POST /api/receipts/:id/confirm and GET /api/receipts/:id (currentCheck).
 * Money is integer sen; dates are YYYY-MM-DD.
 */
import type { DocumentType, LineItemFlags, Relationship, SourceCitation } from "./policyTypes";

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


// ---------------------------------------------------------------------------
// API response shapes (server/src/routes/*)
// ---------------------------------------------------------------------------

export type ReceiptStatus = "uploaded" | "extracting" | "needs_review" | "ready" | "checked" | "failed";

export interface ReviewIssue {
  path: string;
  message: string;
}

export interface ReceiptHeader {
  id: number;
  batchId: string | null;
  status: ReceiptStatus;
  stage: string | null;
  progress: number;
  fileName: string | null;
  fileUrl: string | null;
  documentType: DocumentType | null;
  merchantName: string | null;
  merchantRegNo: string | null;
  merchantAddress: string | null;
  receiptNo: string | null;
  date: string | null;
  dischargeDate: string | null;
  patientMemberId: number | null;
  patientNamePrinted: string | null;
  memberName: string | null;
  payerName: string | null;
  diagnosis: string | null;
  subtotalSen: number | null;
  taxSen: number | null;
  discountSen: number | null;
  roundingSen: number | null;
  totalSen: number | null;
  paymentMethod: string | null;
  overallConfidence: number | null;
  extractionSource: "ai" | "fallback" | "manual" | null;
  preApprovalConfirmed: boolean;
  totalMismatchAccepted: boolean;
  warningsAcknowledged: boolean;
  warnings: string[];
  error: { code: string | null; message: string | null } | null;
  userEditedFields: string[];
  createdAt: string;
}

export interface LineItem {
  id: number;
  description: string;
  quantity: number;
  unitPriceSen: number;
  amountSen: number;
  expenseType: string;
  flags: LineItemFlags;
  confidence: number;
  userEdited: boolean;
}

export interface ClaimSummary {
  id: number;
  channel: "company" | "insurance";
  benefitId: string | null;
  amountSen: number;
  status: ClaimStatus;
  deadline: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  rejectedReason: string | null;
  insuredShareSen: number;
}

export interface ReliefRecordSummary {
  id: number;
  ya: number;
  poolCode: string;
  itemCode: string;
  amountSen: number;
  status: ReliefStatus;
}

export interface ReceiptDetail extends ReceiptHeader {
  lineItems: LineItem[];
  reviewIssues: ReviewIssue[];
  currentCheck: CheckResult | null;
  claims: ClaimSummary[];
  taxReliefRecords: ReliefRecordSummary[];
  locked: boolean;
}

/** Smart Ledger relief status of a ledger entry (receipt-linked or hand-added). */
export type LedgerReliefStatus = "confirmed" | "possible" | "not_relevant";

export interface ReceiptListItem extends ReceiptHeader {
  reliefStatus: LedgerReliefStatus | null;
  summary: { outOfPocketSen: number; insuranceSen: number; companySen: number; reliefSen: number; estTaxSavedSen: number } | null;
}

export interface BatchItem {
  receiptId?: number;
  fileName: string | null;
  fileUrl: string | null;
  status: ReceiptStatus | "duplicate";
  stage?: string | null;
  progress?: number;
  merchantName?: string | null;
  totalSen?: number | null;
  warnings?: string[];
  error?: { code: string | null; message: string | null } | null;
  duplicateOf?: number;
}

export interface BatchUploadResponse {
  batchId: string;
  items: BatchItem[];
}

export interface ConfirmAllResponse {
  results: { receiptId: number; ok: boolean; result?: CheckResult; error?: { code: string; message: string } }[];
  skipped: { receiptId: number; reason: string }[];
}

export interface ExampleReceipt {
  id: string;
  title: string;
  url: string;
  fileName: string;
  thumbnailUrl: string;
  headline?: boolean;
}

export type ClaimStatus = "pending" | "submitted" | "paid" | "rejected" | "cancelled";
export type ReliefStatus = "planned" | "kept" | "filed" | "cancelled";

export interface Claim {
  id: number;
  receiptId: number;
  channel: "company" | "insurance";
  benefitId: string | null;
  benefitName: string | null;
  memberName: string | null;
  amountSen: number;
  status: ClaimStatus;
  deadline: string | null;
  daysLeft: number | null;
  submittedAt: string | null;
  paidAt: string | null;
  rejectedReason: string | null;
  merchantName: string | null;
  receiptDate: string | null;
}

export interface ReliefRecord {
  id: number;
  ya: number;
  poolCode: string;
  itemCode: string;
  memberId: number | null;
  amountSen: number;
  status: ReliefStatus;
  merchantName: string | null;
  receiptId: number;
}

export interface CompanyBalanceRow {
  benefitId: string;
  name: string;
  scope: "family" | "per_person" | "employee";
  memberId: number | null;
  memberName: string | null;
  limitSen: number | null;
  pendingSen: number;
  submittedSen: number;
  paidSen: number;
  usedSen: number;
  remainingSen: number | null;
  periodEnd: string;
  deadline: string | null;
}

export interface InsuranceBalances {
  planName: string;
  policyYearStart: string;
  policyYearEnd: string;
  persons: {
    name: string;
    memberId: number | null;
    relationship: Relationship;
    annualLimitSen: number | null;
    usedSen: number;
    remainingSen: number | null;
    limitGroups: { id: string; name: string; limitSen: number; usedSen: number; remainingSen: number }[];
    coInsurance: { usedSen: number; capSen: number } | null;
  }[];
}

export interface TaxBalances {
  ya: number;
  pools: {
    poolCode: string;
    name: string;
    limitSen: number;
    usedSen: number;
    possibleSen: number;
    remainingSen: number;
    items: { itemCode: string; name: string; subLimitSen: number | null; usedSen: number; possibleSen: number; remainingSen: number | null }[];
  }[];
  reliefSen: number;
  estTaxSavedSen: number;
  marginalTaxRatePercent: number;
  expenseDeadline: string;
  disclaimer: string;
}

export interface Balances {
  company: CompanyBalanceRow[];
  insurance: InsuranceBalances | null;
  tax: TaxBalances | null;
}

export interface Reminder {
  id: string;
  type: "claim_deadline" | "benefit_expiring" | "tax_year_end" | "filing" | "needs_review";
  severity: "info" | "warning" | "urgent";
  title: string;
  detail: string;
  date: string;
  daysLeft: number;
  action: { label: string; href: string };
}

export interface Summary {
  year: number;
  receiptsCount: number;
  totalSpentSen: number;
  insurancePaysSen: number;
  companyPaysSen: number;
  receivedSen: number;
  pendingClaimsSen: number;
  outOfPocketSen: number;
  reliefSen: number;
  estTaxSavedSen: number;
  possibleReliefSen: number;
  missingReceiptsCount: number;
  needsReviewCount: number;
}

export interface UserProfile {
  name: string;
  employerName: string | null;
  employmentType: "permanent_confirmed" | "probation" | "contract_12m_plus" | "intern_or_short_contract";
  employmentStartDate: string | null;
  estAnnualChargeableIncomeSen: number;
  taxResident: boolean;
  marginalTaxRatePercent: number | null;
  /** UI language, remembered per user (v3). */
  language: "en" | "ms" | "zh";
  taxYear: number;
  /** When this profile was created, "YYYY-MM-DD HH:MM:SS" (UTC): how long it has been tracking. */
  createdAt: string;
}

export interface Member {
  id: number;
  name: string;
  relationship: Relationship;
  dob: string;
  age: number;
  isDisabled: boolean;
  isStudying: boolean;
  aliases: string[];
}

export interface ProfileResponse {
  user: UserProfile;
  members: Member[];
}

export interface AiStatus {
  configured: boolean;
  baseUrl: string;
  receiptModel: string;
  docModel: string;
  reachable: boolean;
  availableModels: string[];
  fallbackEnabled: boolean;
}
