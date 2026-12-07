import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { fileUrl } from "../lib/files.js";
import { today } from "../lib/dates.js";
import { formatRM } from "../lib/money.js";
import { matchMember, normalizeName } from "../domain/matchMember.js";
import { MEDICAL_EXPENSE_TYPES } from "../engine/types.js";
import type { CompanyPolicy, ExpenseType, ExtractedReceipt, InsurancePolicy, LineItemFlags, Relationship } from "../config/policyTypes.js";
import { getActiveVersion } from "./policyStore.js";

export const OFFLINE_DEMO_WARNING = "Offline demo result (ILMU AI not reachable)";
const MISMATCH_PREFIX = "Items add up to";
const DUPLICATE_PREFIX = "possible_duplicate:";

export type ReceiptStatus = "uploaded" | "extracting" | "needs_review" | "ready" | "checked" | "failed";

export interface ReceiptRow {
  id: number;
  user_id: number;
  batch_id: string | null;
  file_id: string | null;
  status: ReceiptStatus;
  document_type: string | null;
  merchant_name: string | null;
  merchant_reg_no: string | null;
  merchant_address: string | null;
  receipt_no: string | null;
  receipt_date: string | null;
  discharge_date: string | null;
  patient_member_id: number | null;
  patient_name_printed: string | null;
  payer_name: string | null;
  diagnosis: string | null;
  subtotal_sen: number | null;
  tax_sen: number | null;
  discount_sen: number | null;
  rounding_sen: number | null;
  total_sen: number;
  payment_method: string | null;
  overall_confidence: number | null;
  extraction_source: "ai" | "fallback" | "manual" | null;
  ai_model: string | null;
  warnings_json: string;
  current_check_id: number | null;
  pre_approval_confirmed: number;
  total_mismatch_accepted: number;
  warnings_acknowledged: number;
  sha256: string | null;
  file_name: string | null;
  stage: string | null;
  progress: number;
  error_code: string | null;
  error_message: string | null;
  user_edited_fields: string;
  created_at: string;
  updated_at: string | null;
}

export interface LineItemRow {
  id: number;
  receipt_id: number;
  position: number;
  description: string;
  quantity: number;
  unit_price_sen: number;
  amount_sen: number;
  expense_type: ExpenseType;
  flags_json: string;
  confidence: number | null;
  user_edited: number;
}

export interface MemberRow {
  id: number;
  name: string;
  relationship: Relationship;
  dob: string;
  is_disabled: number;
  is_studying: number;
  aliases: string;
  archived: number;
}

export const memberView = (m: MemberRow) => ({ id: m.id, name: m.name, aliases: JSON.parse(m.aliases) as string[] });

export function activeMembers(): MemberRow[] {
  return db.prepare("SELECT * FROM family_members WHERE user_id = ? AND archived = 0 ORDER BY id").all(currentUserId()) as MemberRow[];
}

export function getMember(id: number | null): MemberRow | null {
  if (id == null) return null;
  return (db.prepare("SELECT * FROM family_members WHERE id = ? AND user_id = ?").get(id, currentUserId()) as MemberRow | undefined) ?? null;
}

/** All family entries for one insured person, including archived entries with older claims. */
export function insuranceMemberIds(policy: InsurancePolicy, insured: InsurancePolicy["insuredPersons"][number]): number[] {
  const members = db.prepare("SELECT * FROM family_members WHERE user_id = ?").all(currentUserId()) as MemberRow[];
  return members.filter((m) => policy.insuredPersons.find((p) => matchMember(p.name, [memberView(m)])) === insured).map((m) => m.id);
}

export function getReceiptRow(id: number): ReceiptRow | null {
  return (db.prepare("SELECT * FROM receipts WHERE id = ? AND user_id = ?").get(id, currentUserId()) as ReceiptRow | undefined) ?? null;
}

export function getLineItems(receiptId: number): LineItemRow[] {
  return db.prepare("SELECT * FROM receipt_line_items WHERE receipt_id = ? ORDER BY position").all(receiptId) as LineItemRow[];
}

export const warningsOf = (r: ReceiptRow) => JSON.parse(r.warnings_json) as string[];

/** True when a submitted/paid claim or a kept/filed relief record exists for the receipt. */
export function isLocked(receiptId: number): boolean {
  const claim = db.prepare("SELECT 1 FROM claims WHERE receipt_id = ? AND status IN ('submitted','paid') LIMIT 1").get(receiptId);
  const relief = db.prepare("SELECT 1 FROM tax_relief_records WHERE receipt_id = ? AND status IN ('kept','filed') LIMIT 1").get(receiptId);
  return Boolean(claim || relief);
}

// ---------------------------------------------------------------------------
// Review status (Part 3 section 3.4)
// ---------------------------------------------------------------------------

export interface ReviewIssue {
  path: string;
  message: string;
}

export function receiptDateIssues(r: Pick<ReceiptRow, "receipt_date" | "discharge_date">): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  const now = today();
  if (!r.receipt_date) issues.push({ path: "date", message: "The receipt date is missing." });
  else if (r.receipt_date > now) issues.push({ path: "date", message: "The receipt date cannot be in the future." });
  if (r.discharge_date && r.discharge_date > now) issues.push({ path: "dischargeDate", message: "The discharge date cannot be in the future." });
  return issues;
}

/**
 * Whether the receipt's own printed amounts explain the gap between its items and its total:
 * total = items - discount + tax + rounding. Either the discount or the tax may already be
 * inside the item prices ("SST included", net prices), so each may also be left out.
 */
export function totalExplained(r: Pick<ReceiptRow, "total_sen" | "discount_sen" | "tax_sen" | "rounding_sen">, itemsSumSen: number): boolean {
  const gap = r.total_sen - itemsSumSen;
  const rounding = r.rounding_sen ?? 0;
  const discount = r.discount_sen ?? 0;
  const tax = r.tax_sen ?? 0;
  return gap === 0 || [rounding, rounding - discount, rounding + tax, rounding - discount + tax].includes(gap);
}

export function reviewIssues(r: ReceiptRow, items: LineItemRow[], company: CompanyPolicy | null): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  const member = getMember(r.patient_member_id);
  if (!member || member.archived) issues.push({ path: "patientMemberId", message: "Who was this for?" });
  issues.push(...receiptDateIssues(r));
  if (items.length === 0) issues.push({ path: "lineItems", message: "Add at least one item." });
  items.forEach((it, i) => {
    if ((it.confidence ?? 1) < 0.7) issues.push({ path: `lineItems.${i}`, message: `Please check "${it.description}".` });
  });
  if ((r.overall_confidence ?? 1) < 0.8) issues.push({ path: "overallConfidence", message: "Parts of the receipt were hard to read. Please check it." });
  const sum = items.reduce((s, it) => s + it.amount_sen, 0);
  if (items.length > 0 && !totalExplained(r, sum)) {
    // Accepting the mismatch suppresses this review prompt only; checkReceipt still refuses
    // to confirm, because money cannot be allocated against amounts the receipt does not
    // add up to. Reconcile the line items (or the total) so the sum equals the total.
    if (!r.total_mismatch_accepted) {
      issues.push({ path: "totalSen", message: `${MISMATCH_PREFIX} ${formatRM(sum)} but the total is ${formatRM(r.total_sen)}.` });
    } else {
      issues.push({ path: "totalSen", message: `The items add up to ${formatRM(sum)}, not the printed total ${formatRM(r.total_sen)}. Fix the line items, the total, or the discount, tax and rounding so they match before confirming.` });
    }
  }
  const rejected = new Set<string>(["not_a_receipt", ...(company?.claimRules.rejectedDocumentTypes ?? [])]);
  if (r.document_type && rejected.has(r.document_type)) {
    issues.push({ path: "documentType", message: `A ${r.document_type.replace(/_/g, " ")} is not accepted as proof of payment.` });
  }
  const open = warningsOf(r).filter((w) => w !== OFFLINE_DEMO_WARNING && !w.startsWith(MISMATCH_PREFIX));
  if (open.length > 0 && !r.warnings_acknowledged) {
    issues.push({ path: "warnings", message: open.map(describeWarning).join(" ") });
  }
  if (company && member && !r.pre_approval_confirmed) {
    for (const it of items) {
      const first = company.benefits.find(
        (b) => b.enabled && b.coveredExpenseTypes.includes(it.expense_type) && b.coveredRelationships.includes(member.relationship)
      );
      if (first?.requiresPreApproval) {
        issues.push({ path: "preApprovalConfirmed", message: `${first.name} needs written pre-approval. Confirm you have it.` });
        break;
      }
    }
  }
  return issues;
}

export function describeWarning(w: string): string {
  if (w.startsWith(DUPLICATE_PREFIX)) return `This may be a duplicate of receipt #${w.slice(DUPLICATE_PREFIX.length)}.`;
  return w.endsWith(".") ? w : `${w}.`;
}

export function statusFor(r: ReceiptRow, items: LineItemRow[]): "ready" | "needs_review" {
  const company = getActiveVersion("company")?.config as CompanyPolicy | undefined;
  return reviewIssues(r, items, company ?? null).length === 0 ? "ready" : "needs_review";
}

export function refreshStatus(receiptId: number): ReceiptStatus {
  const r = getReceiptRow(receiptId)!;
  const status = statusFor(r, getLineItems(receiptId));
  db.prepare("UPDATE receipts SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, receiptId);
  return status;
}

// ---------------------------------------------------------------------------
// Saving an extraction
// ---------------------------------------------------------------------------

/** Possible duplicates: same merchant + date + total, or same merchant + receipt number. */
export function findDuplicates(receiptId: number, merchant: string | null, date: string | null, totalSen: number, receiptNo: string | null): number[] {
  if (!merchant) return [];
  const target = normalizeName(merchant);
  const rows = db
    .prepare("SELECT id, merchant_name, receipt_date, total_sen, receipt_no FROM receipts WHERE user_id = ? AND id <> ? AND merchant_name IS NOT NULL")
    .all(currentUserId(), receiptId) as { id: number; merchant_name: string; receipt_date: string | null; total_sen: number; receipt_no: string | null }[];
  return rows
    .filter((o) => normalizeName(o.merchant_name) === target)
    .filter((o) => (date && o.receipt_date === date && o.total_sen === totalSen) || (receiptNo && o.receipt_no === receiptNo))
    .map((o) => o.id);
}

export function saveExtraction(
  receiptId: number,
  e: ExtractedReceipt,
  source: "ai" | "fallback",
  aiModel: string | null
): ReceiptStatus {
  const members = activeMembers();
  const tx = db.transaction((): ReceiptStatus => {
    // The extraction must still belong to this entry: after a reset (or any replacement),
    // the same id can hold a different receipt, and a stale job must not overwrite it.
    const current = getReceiptRow(receiptId);
    if (!current || current.status !== "extracting") {
      throw new Error(`receipt ${receiptId} is no longer being read; discarding the extraction`);
    }
    const warnings = [...e.warnings];
    if (source === "fallback" && !warnings.includes(OFFLINE_DEMO_WARNING)) warnings.push(OFFLINE_DEMO_WARNING);
    const now = today();
    if (e.date && e.date > now) warnings.push("The receipt date is in the future");
    if (e.date && e.date < "2020-01-01") warnings.push("The receipt date is before 2020");
    if (["quotation", "payment_slip", "not_a_receipt"].includes(e.documentType)) {
      warnings.push(`This looks like a ${e.documentType.replace(/_/g, " ")}, not a receipt`);
    }
    for (const dup of findDuplicates(receiptId, e.merchant.name || null, e.date, e.totalSen, e.receiptNo)) {
      warnings.push(`${DUPLICATE_PREFIX}${dup}`);
    }

    // Patient: printed name -> member; no name on a non-medical receipt -> the employee.
    let patient = matchMember(e.patientName, members.map((m) => ({ ...memberView(m), row: m })))?.row ?? null;
    const medical = e.lineItems.some((li) => MEDICAL_EXPENSE_TYPES.has(li.expenseType));
    if (!patient && !e.patientName && !medical) patient = members.find((m) => m.relationship === "self") ?? null;

    db.prepare(
      `UPDATE receipts SET document_type = ?, merchant_name = ?, merchant_reg_no = ?, merchant_address = ?, receipt_no = ?,
              receipt_date = ?, discharge_date = ?, patient_member_id = ?, patient_name_printed = ?, payer_name = ?, diagnosis = ?,
              subtotal_sen = ?, tax_sen = ?, discount_sen = ?, rounding_sen = ?, total_sen = ?, payment_method = ?, overall_confidence = ?,
              extraction_json = ?, extraction_source = ?, ai_model = ?, warnings_json = ?, error_code = NULL, error_message = NULL,
              warnings_acknowledged = 0, total_mismatch_accepted = 0, user_edited_fields = '[]', current_check_id = NULL,
              stage = 'Ready for review', progress = 100, updated_at = datetime('now')
        WHERE id = ?`
    ).run(
      e.documentType,
      e.merchant.name || null,
      e.merchant.registrationNo,
      e.merchant.address,
      e.receiptNo,
      e.date,
      e.dischargeDate ?? null,
      patient?.id ?? null,
      e.patientName,
      e.payerName,
      e.diagnosis,
      e.subtotalSen,
      e.taxSen,
      e.discountSen,
      e.roundingSen ?? null,
      e.totalSen,
      e.paymentMethod,
      e.overallConfidence,
      JSON.stringify(e),
      source,
      aiModel,
      JSON.stringify([...new Set(warnings)]),
      receiptId
    );
    db.prepare("DELETE FROM receipt_line_items WHERE receipt_id = ?").run(receiptId);
    const insert = db.prepare(
      `INSERT INTO receipt_line_items (receipt_id, position, description, quantity, unit_price_sen, amount_sen, expense_type, flags_json, confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    e.lineItems.forEach((li, i) =>
      insert.run(receiptId, i, li.description, li.quantity, li.unitPriceSen, li.amountSen, li.expenseType, JSON.stringify(li.flags), li.confidence)
    );
    return refreshStatus(receiptId);
  });
  return tx();
}

export function setStage(receiptId: number, status: ReceiptStatus, stage: string, progress: number): void {
  db.prepare("UPDATE receipts SET status = ?, stage = ?, progress = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    stage,
    progress,
    receiptId
  );
}

export function failReceipt(receiptId: number, code: string, message: string): void {
  db.prepare(
    "UPDATE receipts SET status = 'failed', stage = 'Failed', error_code = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(code, message, receiptId);
}

// ---------------------------------------------------------------------------
// API views
// ---------------------------------------------------------------------------

export const lineItemView = (li: LineItemRow) => ({
  id: li.id,
  description: li.description,
  quantity: li.quantity,
  unitPriceSen: li.unit_price_sen,
  amountSen: li.amount_sen,
  expenseType: li.expense_type,
  flags: JSON.parse(li.flags_json) as LineItemFlags,
  confidence: li.confidence,
  userEdited: li.user_edited === 1,
});

export function receiptHeaderView(r: ReceiptRow) {
  const member = getMember(r.patient_member_id);
  return {
    id: r.id,
    batchId: r.batch_id,
    status: r.status,
    stage: r.stage,
    progress: r.progress,
    fileName: r.file_name,
    fileUrl: r.file_id ? fileUrl(r.file_id) : null,
    documentType: r.document_type,
    merchantName: r.merchant_name,
    merchantRegNo: r.merchant_reg_no,
    merchantAddress: r.merchant_address,
    receiptNo: r.receipt_no,
    date: r.receipt_date,
    dischargeDate: r.discharge_date,
    patientMemberId: r.patient_member_id,
    patientNamePrinted: r.patient_name_printed,
    memberName: member?.name ?? null,
    payerName: r.payer_name,
    diagnosis: r.diagnosis,
    subtotalSen: r.subtotal_sen,
    taxSen: r.tax_sen,
    discountSen: r.discount_sen,
    roundingSen: r.rounding_sen,
    totalSen: r.total_sen,
    paymentMethod: r.payment_method,
    overallConfidence: r.overall_confidence,
    extractionSource: r.extraction_source,
    preApprovalConfirmed: r.pre_approval_confirmed === 1,
    totalMismatchAccepted: r.total_mismatch_accepted === 1,
    warningsAcknowledged: r.warnings_acknowledged === 1,
    warnings: warningsOf(r),
    error: r.status === "failed" ? { code: r.error_code, message: r.error_message } : null,
    userEditedFields: JSON.parse(r.user_edited_fields) as string[],
    createdAt: r.created_at,
  };
}
