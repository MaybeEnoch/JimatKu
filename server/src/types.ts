export type Channel = "company" | "insurance" | "tax";

export type CheckStatus =
  | "claimable"
  | "not_covered"
  | "eligible"
  | "not_eligible"
  | "limit_reached";

export interface CompanyBenefit {
  id: number;
  category: string;
  annual_limit: number;
  reset_month: number;
  deadline: string;
}

export interface InsuranceRule {
  id: number;
  category: string;
  covered: 0 | 1;
  annual_limit: number;
  exclusion_notes: string;
}

export interface ReliefRule {
  id: number;
  category: string;
  lhdn_section: string;
  limit: number;
  eligibility_notes: string;
}

export interface ReceiptRow {
  id: number;
  user_id: number;
  merchant: string;
  amount: number;
  receipt_date: string;
  category: string;
  patient: string;
  image_path: string | null;
  confidence: number | null;
  created_at: string;
}

export interface ClaimRow {
  id: number;
  receipt_id: number;
  channel: Channel;
  status: "pending" | "submitted" | "paid" | "rejected";
  amount: number;
  created_at: string;
}

export interface ChannelResult {
  channel: Channel;
  status: CheckStatus;
  amount: number;
  remaining: number | null;
  reason: string;
  deadline?: string;
}

export interface ParsedReceipt {
  merchant: string;
  amount: number;
  date: string;
  category: string;
  confidence: number;
}

export interface CheckResponse {
  receipt_id: string;
  out_of_pocket: number;
  results: ChannelResult[];
}
