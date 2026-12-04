export type Channel = "company" | "insurance" | "tax";

export type CheckStatus =
  | "claimable"
  | "not_covered"
  | "eligible"
  | "not_eligible"
  | "limit_reached";

export type ClaimStatus = "pending" | "submitted" | "paid" | "rejected";

export interface Profile {
  name: string;
  employer: string;
  insurance_plan: string;
  family_members: string[];
}

export interface Receipt {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  category: string;
  patient: string;
  image_id: string | null;
  confidence: number | null;
  created_at: string;
  claims?: { channel: Channel; status: ClaimStatus; amount: number }[];
  check?: SavedCheck | null;
  needs_review?: boolean;
}

export interface ChannelResult {
  channel: Channel;
  status: CheckStatus;
  amount: number;
  remaining: number | null;
  reason: string;
  deadline?: string;
}

export interface SavedCheck {
  out_of_pocket: number;
  out_of_pocket_is_estimate: boolean;
  results: ChannelResult[];
}

export interface CheckResponse extends SavedCheck {
  receipt_id: string;
}

export interface BalanceRow {
  channel: Channel;
  /** Company/insurance rows have a category; tax rows use a shared relief group. */
  category?: string;
  group?: string;
  categories?: string[];
  lhdn_section?: string;
  limit: number;
  used: number;
  remaining: number;
  deadline?: string;
  period?: number;
}

export interface Balances {
  period: number;
  as_of: string;
  company: BalanceRow[];
  insurance: BalanceRow[];
  tax: BalanceRow[];
}

export interface Reminder {
  type: "deadline" | "reset";
  title: string;
  detail: string;
  date: string;
}

export interface Claim {
  id: string;
  receipt_id: string;
  channel: Channel;
  status: ClaimStatus;
  amount: number;
  merchant: string | null;
  category: string | null;
  receipt_date: string | null;
  /** Present only in history mode: false for rejected/superseded rows. */
  is_active?: boolean;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  profile: () => fetch("/api/profile").then((r) => json<Profile>(r)),

  receipts: () => fetch("/api/receipts").then((r) => json<Receipt[]>(r)),

  receipt: (id: string) => fetch(`/api/receipts/${id}`).then((r) => json<Receipt>(r)),

  uploadReceipt: (file: File, patient: string) => {
    const form = new FormData();
    form.append("image", file);
    form.append("patient", patient);
    return fetch("/api/receipts", { method: "POST", body: form }).then((r) => json<Receipt>(r));
  },

  checkReceipt: (id: string) =>
    fetch(`/api/receipts/${id}/check`, { method: "POST" }).then((r) => json<CheckResponse>(r)),

  patchReceipt: (id: string, patch: Partial<Pick<Receipt, "merchant" | "amount" | "category" | "patient" | "date">>) =>
    fetch(`/api/receipts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).then((r) => json<Receipt>(r)),

  deleteReceipt: (id: string) =>
    fetch(`/api/receipts/${id}`, { method: "DELETE" }).then((r) => json<{ deleted: true }>(r)),

  claims: (history = false) =>
    fetch(`/api/claims${history ? "?history=1" : ""}`).then((r) => json<Claim[]>(r)),

  patchClaim: (id: string, status: ClaimStatus) =>
    fetch(`/api/claims/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }).then((r) => json<Claim>(r)),

  balances: () => fetch("/api/balances").then((r) => json<Balances>(r)),

  reminders: () => fetch("/api/reminders").then((r) => json<Reminder[]>(r)),
};
