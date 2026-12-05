export type Channel = "company" | "insurance" | "tax";

export type CheckStatus =
  | "claimable"
  | "not_covered"
  | "eligible"
  | "not_eligible"
  | "limit_reached";

export type ClaimStatus = "pending" | "submitted" | "paid" | "rejected";

export interface CompanyBenefitRule {
  category: string;
  annual_limit_sen: number;
  reset_month: number;
  period: number;
  deadline: string;
}

export interface InsurancePlanRule {
  category: string;
  covered: 0 | 1;
  annual_limit_sen: number;
  exclusion_notes: string;
}

export interface ReliefRuleData {
  category: string;
  lhdn_section: string;
  limit_group: string;
  relief_limit_sen: number;
  /** Optional cap for this category alone, inside its group's shared limit. */
  sublimit_sen: number | null;
  eligibility_notes: string;
  period: number;
}

export interface ReceiptLike {
  category: string;
  amount_sen: number;
  date: string;
}

export interface ChannelResult {
  channel: Channel;
  status: CheckStatus;
  amount_sen: number;
  remaining_sen: number | null;
  reason: string;
  deadline?: string;
}

export interface ClaimRow {
  id: number;
  receipt_id: number;
  channel: Channel;
  status: ClaimStatus;
  amount_sen: number;
  category: string;
  period: number;
  created_at: string;
  updated_at: string;
}

export interface ReceiptRow {
  id: number;
  user_id: number;
  merchant: string;
  amount_sen: number;
  receipt_date: string;
  category: string;
  patient: string;
  image_path: string | null;
  image_mimetype: string | null;
  confidence: number | null;
  created_at: string;
}

export interface ParsedReceipt {
  merchant: string;
  amount: number;
  date: string;
  category: string;
  confidence: number;
}

export const CATEGORIES = ["dental", "medical", "vaccination", "optical", "wellness"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CLAIM_TRANSITIONS: Record<ClaimStatus, ClaimStatus[]> = {
  pending: ["submitted", "rejected"],
  submitted: ["paid", "rejected"],
  rejected: ["pending"],
  paid: [],
};
