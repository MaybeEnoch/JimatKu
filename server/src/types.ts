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

/** The waterfall for one category group of a receipt's line items. */
export interface GroupResult {
  category: string;
  amount_sen: number;
  out_of_pocket_sen: number;
  results: ChannelResult[];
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
  /** The printed total. Line items may not add up to it (a warning, not an error). */
  amount: number;
  date: string;
  /** Main category: the category with the largest line-item total. */
  category: string;
  confidence: number;
  items: ItemRow[];
}

/** One line on a receipt, amount in sen. */
export interface ItemRow {
  description: string;
  amount_sen: number;
  category: string;
  confidence: number | null;
}

/**
 * Line-item categories. cosmetic (e.g. whitening) and other (medicine,
 * groceries) match no benefit, insurance or relief rule, so they never get
 * money back.
 */
export const CATEGORIES = ["dental", "medical", "vaccination", "optical", "wellness", "cosmetic", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CLAIM_TRANSITIONS: Record<ClaimStatus, ClaimStatus[]> = {
  pending: ["submitted", "rejected"],
  submitted: ["paid", "rejected"],
  rejected: ["pending"],
  paid: [],
};
