/**
 * Typed fetch wrapper for every JimatKu endpoint (Parts 1 to 3).
 * Errors throw ApiError with the server's { error: { code, message, details } }.
 */
import type { CompanyPolicy, InsurancePolicy } from "./policyTypes";
import type {
  AiStatus,
  Balances,
  BatchItem,
  BatchUploadResponse,
  CheckResult,
  Claim,
  ClaimStatus,
  ConfirmAllResponse,
  ExampleReceipt,
  Member,
  ProfileResponse,
  ReceiptDetail,
  ReceiptListItem,
  ReliefRecord,
  ReliefStatus,
  Reminder,
  Summary,
  UserProfile,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// v3 journey: progress, tax facts, estimate
// ---------------------------------------------------------------------------

export interface ProgressResponse {
  steps: { step: number; completedAt: string }[];
  nextStep: number;
}

export interface FactMeta {
  label: string;
  value: unknown;
  source_url: string;
  last_checked: string;
  verified: boolean;
  note?: string;
  unit?: string;
}

export interface TaxFactsResponse {
  facts: {
    taxYear: number;
    bands: { fromSen: number; toSen: number | null; ratePercent: number }[];
    filingThresholdSen: number;
    reliefSelfSen: number;
    reliefEpfCapSen: number;
    reliefLifeEpfCombinedCapSen: number;
    reliefSocsoEisCapSen: number;
    rebateSen: number;
    rebateMaxChargeableSen: number;
  };
  file: { facts: Record<string, FactMeta> };
}

export interface TaxEstimateInput {
  employmentIncomeSen: number;
  epfSen?: number;
  socsoEisSen?: number;
  lifeInsuranceSen?: number;
  receiptReliefSen?: number;
  pcbPaidSen?: number;
  zakatPaidSen?: number;
}

export interface TaxEstimateResponse {
  result: {
    reliefsSen: number;
    chargeableIncomeSen: number;
    bands: { fromSen: number; toSen: number | null; ratePercent: number; taxableSen: number; taxSen: number }[];
    taxBeforeRebateSen: number;
    rebateSen: number;
    taxAfterRebateSen: number;
    zakatCreditSen: number;
    pcbPaidSen: number;
    finalTaxSen: number;
    outcome: "refund" | "balanced" | "pay";
    amountSen: number;
    marginalRatePercent: number;
  };
  disclaimer: string;
}

// ---------------------------------------------------------------------------
// v3 EA decoder
// ---------------------------------------------------------------------------

export interface EaExtractionInput {
  employerName: string;
  grossSalarySen: number;
  bonusSen?: number;
  allowancesSen?: number;
  otherIncomeSen?: number;
  epfEmployeeSen?: number;
  socsoSen?: number;
  eisSen?: number;
  pcbPaidSen?: number;
  zakatPaidSen?: number;
}

export interface EaExtraction extends Required<EaExtractionInput> {
  confidence: Record<string, number>;
  warnings: string[];
}

export interface EaParseResponse {
  extraction: EaExtraction;
  source: "ai" | "sample";
  model: string | null;
  privacy: { imageStored: boolean; personalData: string };
}

export interface EaRecord {
  id: number;
  ya: number;
  source: "sample" | "manual" | "ai";
  employerName: string | null;
  grossSalarySen: number;
  bonusSen: number;
  allowancesSen: number;
  otherIncomeSen: number;
  epfEmployeeSen: number;
  socsoSen: number;
  eisSen: number;
  pcbPaidSen: number;
  zakatPaidSen: number;
  confirmedAt: string | null;
  createdAt: string;
}

export interface EaResponse {
  ea: EaRecord | null;
}

// ---------------------------------------------------------------------------
// v3 cheat sheet
// ---------------------------------------------------------------------------

export interface CheatsheetResponse {
  ya: number;
  hasEa: boolean;
  employerName: string | null;
  items: { id: string; valueSen: number; formField: string | null }[];
  outcome: "refund" | "balanced" | "pay";
  amountSen: number;
  estimate: TaxEstimateResponse["result"];
  safeEstimate: {
    outcome: "refund" | "balanced" | "pay";
    amountSen: number;
    provenReliefSen: number;
    unprovenReliefSen: number;
    fullOutcome: "refund" | "balanced" | "pay";
    fullAmountSen: number;
  } | null;
  practiceMode: string;
  disclaimer: string;
}

// ---------------------------------------------------------------------------
// v3 pre-filing audit + claim packs
// ---------------------------------------------------------------------------

export interface PrefilingFinding {
  findingId: string;
  rule: string;
  targetId: number;
  lineId?: number;
  severity: "high" | "medium" | "low";
  values: Record<string, string | number>;
}

export interface PrefilingResponse {
  ya: number;
  checksPassed: boolean;
  greenTick: boolean;
  openFindings: PrefilingFinding[];
  pendingFindings: PrefilingFinding[];
  pendingCount: number;
  dismissedCount: number;
}

export interface ClaimPackReceipt {
  id: number;
  merchantName: string | null;
  date: string | null;
  totalSen: number;
  documentType: string | null;
  fileUrl: string | null;
}

export interface ClaimPack {
  id: number;
  title: string;
  status: "draft" | "submitted" | "paid";
  fromDate: string | null;
  toDate: string | null;
  note: string | null;
  createdAt: string;
  totalSen: number;
  receiptsCount: number;
  receipts: ClaimPackReceipt[];
}

// ---------------------------------------------------------------------------
// v3 money management
// ---------------------------------------------------------------------------

export interface ImportPreviewRow {
  row: number;
  date: string | null;
  rawDate: string;
  description: string;
  amountSen: number | null;
  category: string;
  duplicate: boolean;
  valid: boolean;
}

export interface ImportPreviewResponse {
  fileName: string;
  headers: string[];
  totalRows: number;
  preview: ImportPreviewRow[];
}

export interface MonthlyStatement {
  month: string;
  incomeSen: number;
  totalSpentSen: number;
  netSen: number;
  spendingByCategory: { category: string; sen: number; prevSen: number; changePercent: number | null }[];
  claimedSen: number;
  reimbursedSen: number;
  insuranceSen: number;
  reliefUsedSen: number;
  missingReceiptsCount: number;
  receiptsCount: number;
  auditFindings: { rule: "R7" | "R8"; severity: "medium" | "low"; category?: string; merchant?: string; values: Record<string, string | number> }[];
  insights: { key: string; values: Record<string, string | number> }[];
  setAsideSen: number | null;
  estimateNote: "balance" | "refund" | null;
  disclaimer: string;
}

export interface Budget {
  category: string;
  limitSen: number;
  usedSen: number;
  level: "ok" | "amber" | "red";
}

export interface Goal {
  id: number;
  name: string;
  targetSen: number;
  targetDate: string | null;
  savedSen: number;
  progressPercent: number;
  createdAt: string;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined || body instanceof FormData ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network_error", "Can't reach the JimatKu server. Is it running?");
  }
  const text = await res.text();
  const json: unknown = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? "http_error", err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return json as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const get = <T>(url: string) => request<T>("GET", url);
const post = <T>(url: string, body?: unknown) => request<T>("POST", url, body ?? {});
const patch = <T>(url: string, body: unknown) => request<T>("PATCH", url, body);
const put = <T>(url: string, body: unknown) => request<T>("PUT", url, body);
const del = <T>(url: string) => request<T>("DELETE", url);

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

export type PolicyKind = "company" | "insurance";
export type PolicyConfig = CompanyPolicy | InsurancePolicy;

export interface PolicyDocument {
  id: string;
  kind: PolicyKind;
  fileId: string;
  fileName: string;
  title: string;
  issuedOn: string | null;
  precedence: number;
  mime: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  fileUrl: string;
  duplicate?: boolean;
}

export interface VersionMeta {
  id: number;
  version: number;
  status: "draft" | "active" | "archived";
  source: "seed" | "ai" | "manual" | "fallback";
  createdAt: string;
  activatedAt: string | null;
  documentIds: string[];
  summary: string;
}

export interface ActivePolicy {
  config: PolicyConfig | null;
  versionId: number | null;
  version: number | null;
  source: VersionMeta["source"] | null;
  activatedAt: string | null;
  documentIds: string[];
  summary?: string;
  documents: PolicyDocument[];
}

export interface PolicyConflict {
  path: string;
  values: { value: unknown; documentId: string; quote: string }[];
  chosen: unknown;
  reason: string;
}

export interface DiffEntry {
  path: string;
  label: string;
  before: string | null;
  after: string | null;
}

export interface ExtractionJob {
  id: string;
  kind: PolicyKind;
  status: "queued" | "running" | "succeeded" | "failed";
  stage: string | null;
  progress: number;
  usedFallback: boolean;
  error?: { code: string; message: string };
  result?: {
    draftVersionId: number;
    config: PolicyConfig;
    conflicts: PolicyConflict[];
    missing: { path: string; message: string }[];
    warnings: { path: string | null; message: string }[];
    diff: DiffEntry[];
  };
}

export type CatalogControl =
  | "text"
  | "money"
  | "percent"
  | "integer"
  | "date"
  | "month-day"
  | "boolean"
  | "select"
  | "multiselect"
  | "relationships"
  | "expenseTypes"
  | "list-text";

export interface CatalogEntry {
  path: string;
  label: string;
  help: string;
  control: CatalogControl;
  options?: { value: string; label: string }[];
  unit?: string;
  group: string;
  readOnly?: boolean;
}

export interface Catalog {
  kind: PolicyKind;
  groups: { id: string; label: string; repeatable?: string }[];
  entries: CatalogEntry[];
  expenseTypes: { value: string; label: string; group: string }[];
  relationships: { value: string; label: string }[];
}

export const policyApi = (kind: PolicyKind) => ({
  active: () => get<ActivePolicy>(`/api/policies/${kind}`),
  catalog: () => get<Catalog>(`/api/policies/${kind}/catalog`),
  versions: () => get<{ versions: VersionMeta[] }>(`/api/policies/${kind}/versions`),
  version: (id: number) => get<VersionMeta & { config: PolicyConfig }>(`/api/policies/${kind}/versions/${id}`),
  activate: (id: number) =>
    post<{ activated: true; versionId: number; version: number; pendingReceiptsAffected: number }>(`/api/policies/${kind}/versions/${id}/activate`),
  createDraft: (from: "active" | "template" | number) => post<VersionMeta & { config: PolicyConfig }>(`/api/policies/${kind}/drafts`, { from }),
  saveDraft: (id: number, config: PolicyConfig) => put<VersionMeta & { config: PolicyConfig; diffVsActive: DiffEntry[] }>(`/api/policies/${kind}/draft/${id}`, config),
  resetDemo: () => post<VersionMeta & { config: PolicyConfig; pendingReceiptsAffected: number }>(`/api/policies/${kind}/reset-demo`),
  updateDocument: (id: string, body: { title?: string; issuedOn?: string | null; precedence?: number }) =>
    patch<PolicyDocument>(`/api/policies/${kind}/documents/${id}`, body),
  deleteDocument: (id: string) => del<{ deleted: true }>(`/api/policies/${kind}/documents/${id}`),
  extract: (documentIds: string[]) => post<{ jobId: string }>(`/api/policies/${kind}/extract`, { documentIds }),
  job: (jobId: string) => get<ExtractionJob>(`/api/policies/${kind}/extract/${jobId}`),
});

// ---------------------------------------------------------------------------
// Everything else
// ---------------------------------------------------------------------------

export interface ReceiptPatch {
  documentType?: string;
  merchantName?: string | null;
  merchantRegNo?: string | null;
  receiptNo?: string | null;
  date?: string;
  dischargeDate?: string | null;
  patientMemberId?: number | null;
  payerName?: string | null;
  diagnosis?: string | null;
  discountSen?: number | null;
  taxSen?: number | null;
  roundingSen?: number | null;
  totalSen?: number;
  preApprovalConfirmed?: boolean;
  totalMismatchAccepted?: boolean;
  acknowledgeWarnings?: boolean;
  lineItems?: {
    description: string;
    quantity: number;
    unitPriceSen: number;
    amountSen: number;
    expenseType: string;
    flags: Record<string, boolean>;
  }[];
}

export interface ExpenseItem {
  id: number;
  date: string | null;
  description: string;
  category: string;
  amountSen: number;
  hasFile: boolean;
  status: string;
  editable: boolean;
}

export interface ExpensesResponse {
  month: string;
  totalSen: number;
  prevTotalSen: number;
  count: number;
  byCategory: { category: string; sen: number; sharePercent: number; budgetLimitSen: number | null; level: "ok" | "amber" | "red" | null }[];
  days: { date: string; totalSen: number; items: ExpenseItem[] }[];
}

export interface ExpenseInput {
  date: string;
  description: string;
  amountSen: number;
  category?: string;
}

export interface ProfileSummary {
  id: number;
  name: string;
  employerName: string | null;
  isDemo: boolean;
  createdAt: string;
}

export interface NewProfile {
  name: string;
  dob: string;
  employerName?: string;
}

export const api = {
  aiStatus: () => get<AiStatus>("/api/ai/status"),

  // Profiles: who is using the app. Everything below acts for the one chosen (cookie jimatku_profile).
  profiles: () => get<{ profiles: ProfileSummary[]; demoOnly: boolean }>("/api/profiles"),
  createProfile: (body: NewProfile) => post<{ profile: ProfileSummary }>("/api/profiles", body),
  openDemoProfile: () => post<{ profile: ProfileSummary }>("/api/profiles/demo"),
  resetDemoProfile: (id: number) => post<{ profile: ProfileSummary }>(`/api/profiles/${id}/reset`),
  deleteProfile: (id: number) => del<unknown>(`/api/profiles/${id}`),

  profile: () => get<ProfileResponse>("/api/profile"),
  updateProfile: (body: Partial<Omit<UserProfile, "marginalTaxRatePercent">>) => patch<ProfileResponse>("/api/profile", body),
  addMember: (body: Omit<Member, "id" | "age">) => post<Member>("/api/profile/members", body),
  updateMember: (id: number, body: Partial<Omit<Member, "id" | "age">>) => patch<Member>(`/api/profile/members/${id}`, body),
  archiveMember: (id: number) => del<{ status: "ok" }>(`/api/profile/members/${id}`),

  receipts: (q: { status?: string; memberId?: number; from?: string; to?: string; missingReceipt?: boolean } = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(q))
      if (v !== undefined && v !== "") params.set(k, v === true ? "1" : String(v));
    const qs = params.toString();
    return get<{ receipts: ReceiptListItem[] }>(`/api/receipts${qs ? `?${qs}` : ""}`);
  },
  receipt: (id: number) => get<ReceiptDetail>(`/api/receipts/${id}`),
  batch: (batchId: string) => get<{ batchId: string; items: BatchItem[] }>(`/api/receipts/batches/${batchId}`),
  manualReceipt: () => post<ReceiptDetail>("/api/receipts/manual"),
  /** Attach a receipt photo to a hand-added entry; relief becomes confirmed. */
  attachReceipt: (id: number, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return post<ReceiptDetail>(`/api/receipts/${id}/attach`, form);
  },
  updateReceipt: (id: number, body: ReceiptPatch) => patch<ReceiptDetail>(`/api/receipts/${id}`, body),
  confirmReceipt: (id: number) => post<CheckResult>(`/api/receipts/${id}/confirm`),
  retryReceipt: (id: number) => post<ReceiptDetail>(`/api/receipts/${id}/retry-extraction`),
  deleteReceipt: (id: number) => del<{ deleted: true }>(`/api/receipts/${id}`),
  confirmAll: (receiptIds: number[]) => post<ConfirmAllResponse>("/api/receipts/confirm-all", { receiptIds }),
  recheckPending: () => post<{ rechecked: number; changed: { receiptId: number; before: unknown; after: unknown }[] }>("/api/receipts/recheck-pending"),
  examples: () => get<{ examples: ExampleReceipt[] }>("/api/examples/receipts"),

  claims: () => get<Claim[]>("/api/claims"),
  updateClaim: (id: number, body: { status: ClaimStatus; rejectedReason?: string }) => patch<Claim>(`/api/claims/${id}`, body),
  reliefs: (ya: number) => get<ReliefRecord[]>(`/api/tax-relief?ya=${ya}`),
  updateRelief: (id: number, status: ReliefStatus) => patch<ReliefRecord>(`/api/tax-relief/${id}`, { status }),

  balances: () => get<Balances>("/api/balances"),
  reminders: () => get<{ reminders: Reminder[] }>("/api/reminders"),
  summary: (year: number) => get<Summary>(`/api/summary?year=${year}`),

  // v3 journey
  progress: () => get<ProgressResponse>("/api/progress"),
  completeStep: (step: number) => post<ProgressResponse>("/api/progress", { step }),
  taxFacts: () => get<TaxFactsResponse>("/api/tax/facts"),
  taxEstimate: (body: TaxEstimateInput) => post<TaxEstimateResponse>("/api/tax/estimate", body),
  cheatsheet: () => get<CheatsheetResponse>("/api/tax/cheatsheet"),

  // v3 EA decoder
  ea: () => get<EaResponse>("/api/ea"),
  eaParse: (file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return post<EaParseResponse>("/api/ea/parse", form);
  },
  eaConfirm: (ya: number, extraction: EaExtractionInput) => post<EaResponse>("/api/ea/confirm", { ya, extraction }),
  eaManual: (ya: number, extraction: EaExtractionInput) => post<EaResponse>("/api/ea/manual", { ya, extraction }),
  eaDelete: () => del<{ status: "ok" }>("/api/ea"),

  // v3 audit + claim packs
  prefiling: (ya?: number) => get<PrefilingResponse>(`/api/audit/prefiling${ya ? `?ya=${ya}` : ""}`),
  dismissFinding: (findingId: string) => post<{ status: "ok" }>(`/api/audit/prefiling/${encodeURIComponent(findingId)}/dismiss`),
  laterFinding: (findingId: string) => post<{ status: "ok" }>(`/api/audit/prefiling/${encodeURIComponent(findingId)}/later`),
  restoreFinding: (findingId: string) => post<{ status: "ok" }>(`/api/audit/prefiling/${encodeURIComponent(findingId)}/restore`),
  claimPacks: () => get<{ packs: ClaimPack[] }>("/api/claim-packs"),
  createClaimPack: (body: { title: string; receiptIds: number[]; note?: string }) => post<{ pack: ClaimPack }>("/api/claim-packs", body),
  updateClaimPack: (id: number, status: "draft" | "submitted" | "paid") => patch<{ pack: ClaimPack }>(`/api/claim-packs/${id}`, { status }),
  deleteClaimPack: (id: number) => del<{ status: "ok" }>(`/api/claim-packs/${id}`),

  // v3 money management
  importCsvPreview: (body: { fileName: string; csv: string; map: { dateColumn: string; descriptionColumn: string; amountColumn: string } }) =>
    post<ImportPreviewResponse>("/api/import/csv", body),
  importCsvConfirm: (body: { fileName: string; rows: { date: string; description: string; amountSen: number; category: string }[] }) =>
    post<{ batchId: number; imported: number }>("/api/import/csv/confirm", body),
  expenses: (q: { month: string; category?: string; q?: string }) => {
    const params = new URLSearchParams({ month: q.month });
    if (q.category) params.set("category", q.category);
    if (q.q) params.set("q", q.q);
    return get<ExpensesResponse>(`/api/expenses?${params}`);
  },
  addExpense: (body: ExpenseInput) => post<ExpenseItem>("/api/expenses", body),
  updateExpense: (id: number, body: Partial<ExpenseInput>) => patch<ExpenseItem>(`/api/expenses/${id}`, body),
  deleteExpense: (id: number) => del<{ deleted: boolean; id: number }>(`/api/expenses/${id}`),
  monthlyStatement: (month: string) => get<MonthlyStatement>(`/api/statements/monthly?m=${month}`),
  budgets: () => get<{ budgets: Budget[] }>("/api/budgets"),
  setBudget: (body: { category: string; limitSen: number }) => post<Budget>("/api/budgets", body),
  deleteBudget: (category: string) => del<{ status: "ok" }>(`/api/budgets/${category}`),
  goals: () => get<{ goals: Goal[] }>("/api/goals"),
  createGoal: (body: { name: string; targetSen: number; targetDate?: string }) => post<{ goal: Goal }>("/api/goals", body),
  updateGoal: (id: number, body: Partial<{ name: string; targetSen: number; targetDate: string | null; savedSen: number }>) =>
    patch<{ goal: Goal }>(`/api/goals/${id}`, body),
  deleteGoal: (id: number) => del<{ status: "ok" }>(`/api/goals/${id}`),
};

export type { BatchUploadResponse };
