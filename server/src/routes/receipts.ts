import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { AppError, badRequest, conflict, notFound } from "../lib/errors.js";
import { deleteFileIfUnreferenced, fileUrl, saveFile, sniffMime, upload } from "../lib/files.js";
import { isRealDate, today } from "../lib/dates.js";
import { EXPENSE_TYPES, type CompanyPolicy } from "../config/policyTypes.js";
import { documentTypeSchema, lineItemFlagsSchema, roundingSen } from "../config/policySchemas.js";
import { enqueueExtraction } from "../ai/extractReceipt.js";
import { checkReceipt, currentCheck } from "../services/checkReceipt.js";
import { getActiveVersion } from "../services/policyStore.js";
import {
  getLineItems,
  getMember,
  getReceiptRow,
  isLocked,
  lineItemView,
  receiptHeaderView,
  refreshStatus,
  reviewIssues,
  type LineItemRow,
  type ReceiptRow,
} from "../services/receipts.js";

export const receiptsRouter = Router();

const MAX_BATCH = 20;

function idOf(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("invalid_id", "receipt id must be a positive integer");
  return id;
}

function requireReceipt(id: number): ReceiptRow {
  const r = getReceiptRow(id);
  if (!r) throw notFound("not_found", "receipt not found");
  return r;
}

function summaryOf(r: ReceiptRow) {
  const check = currentCheck(r);
  if (!check) return null;
  return {
    outOfPocketSen: check.outOfPocketSen,
    insuranceSen: check.insurancePaysSen,
    companySen: check.companyPaysSen,
    reliefSen: check.reliefSen,
    estTaxSavedSen: check.estTaxSavedSen,
  };
}

/**
 * Smart Ledger status of an entry's tax relief: confirmed (it has a receipt file),
 * possible (hand-added, receipt not attached yet), not_relevant (checked, no relief),
 * or null before it is checked.
 */
function reliefStatus(r: ReceiptRow): "confirmed" | "possible" | "not_relevant" | null {
  const check = currentCheck(r);
  if (!check) return null;
  if (check.reliefSen <= 0) return "not_relevant";
  return r.file_id ? "confirmed" : "possible";
}

function claimsOf(receiptId: number) {
  return (
    db
      .prepare("SELECT * FROM claims WHERE receipt_id = ? ORDER BY id")
      .all(receiptId) as {
      id: number;
      channel: string;
      benefit_id: string | null;
      amount_sen: number;
      status: string;
      deadline: string | null;
      submitted_at: string | null;
      paid_at: string | null;
      rejected_reason: string | null;
      insured_share_sen: number;
    }[]
  ).map((c) => ({
    id: c.id,
    channel: c.channel,
    benefitId: c.benefit_id,
    amountSen: c.amount_sen,
    status: c.status,
    deadline: c.deadline,
    submittedAt: c.submitted_at,
    paidAt: c.paid_at,
    rejectedReason: c.rejected_reason,
    insuredShareSen: c.insured_share_sen,
  }));
}

function reliefsOf(receiptId: number) {
  return (
    db.prepare("SELECT * FROM tax_relief_records WHERE receipt_id = ? ORDER BY id").all(receiptId) as {
      id: number;
      ya: number;
      pool_code: string;
      item_code: string;
      amount_sen: number;
      status: string;
    }[]
  ).map((t) => ({ id: t.id, ya: t.ya, poolCode: t.pool_code, itemCode: t.item_code, amountSen: t.amount_sen, status: t.status }));
}

export function receiptDetail(r: ReceiptRow) {
  const items = getLineItems(r.id);
  const company = getActiveVersion("company")?.config as CompanyPolicy | undefined;
  return {
    ...receiptHeaderView(r),
    reliefStatus: reliefStatus(r),
    lineItems: items.map(lineItemView),
    reviewIssues: r.status === "needs_review" ? reviewIssues(r, items, company ?? null) : [],
    currentCheck: currentCheck(r),
    claims: claimsOf(r.id),
    taxReliefRecords: reliefsOf(r.id),
    locked: isLocked(r.id),
  };
}

/** Cancel the receipt's pending claims and planned relief records (an edit or a re-read invalidates them). */
function invalidateCheck(receiptId: number): void {
  db.prepare("UPDATE claims SET status = 'cancelled', updated_at = datetime('now') WHERE receipt_id = ? AND status = 'pending'").run(receiptId);
  db.prepare("UPDATE tax_relief_records SET status = 'cancelled', updated_at = datetime('now') WHERE receipt_id = ? AND status = 'planned'").run(receiptId);
  db.prepare("UPDATE receipts SET current_check_id = NULL WHERE id = ?").run(receiptId);
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

receiptsRouter.post(
  "/batch",
  upload.array("files", MAX_BATCH),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw badRequest("no_files", `attach 1 to ${MAX_BATCH} files in the 'files' field`);
    const checked = files.map((f) => ({ file: f, mime: sniffMime(f.buffer), sha256: createHash("sha256").update(f.buffer).digest("hex") }));

    const batchId = randomBytes(12).toString("hex");
    db.prepare("INSERT INTO receipt_batches (id, user_id) VALUES (?, ?)").run(batchId, currentUserId());
    const items: { receiptId?: number; fileName: string; status: string; fileUrl: string | null; duplicateOf?: number }[] = [];
    const toExtract: number[] = [];
    const savedFiles: string[] = [];
    try {
      for (const { file, mime, sha256 } of checked) {
        const existing = db
          .prepare("SELECT id, file_id FROM receipts WHERE user_id = ? AND sha256 = ? ORDER BY id LIMIT 1")
          .get(currentUserId(), sha256) as { id: number; file_id: string | null } | undefined;
        if (existing) {
          items.push({ fileName: file.originalname, status: "duplicate", fileUrl: existing.file_id ? fileUrl(existing.file_id) : null, duplicateOf: existing.id });
          continue;
        }
        const saved = saveFile(currentUserId(), file.buffer, file.originalname, mime, "receipt");
        savedFiles.push(saved.id);
        const id = Number(
          db
            .prepare(
              `INSERT INTO receipts (user_id, batch_id, file_id, status, sha256, file_name, stage, progress)
               VALUES (?, ?, ?, 'uploaded', ?, ?, 'Uploading', 10)`
            )
            .run(currentUserId(), batchId, saved.id, sha256, file.originalname).lastInsertRowid
        );
        toExtract.push(id);
        items.push({ receiptId: id, fileName: file.originalname, status: "uploaded", fileUrl: fileUrl(saved.id) });
      }
    } catch (err) {
      for (const id of toExtract) db.prepare("DELETE FROM receipts WHERE id = ?").run(id);
      for (const f of savedFiles) deleteFileIfUnreferenced(f);
      throw err;
    }
    enqueueExtraction(toExtract, req.body?.savedReadings === "1");
    res.status(202).json({ batchId, items });
  })
);

receiptsRouter.get("/batches/:batchId", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM receipts WHERE user_id = ? AND batch_id = ? ORDER BY id")
    .all(currentUserId(), req.params.batchId) as ReceiptRow[];
  const batch = db.prepare("SELECT 1 FROM receipt_batches WHERE id = ? AND user_id = ?").get(req.params.batchId, currentUserId());
  if (!batch) throw notFound("not_found", "batch not found");
  res.json({
    batchId: req.params.batchId,
    items: rows.map((r) => ({
      receiptId: r.id,
      fileName: r.file_name,
      fileUrl: r.file_id ? fileUrl(r.file_id) : null,
      status: r.status,
      stage: r.stage,
      progress: r.progress,
      merchantName: r.merchant_name,
      totalSen: r.status === "uploaded" || r.status === "extracting" || r.status === "failed" ? null : r.total_sen,
      warnings: JSON.parse(r.warnings_json) as string[],
      error: r.status === "failed" ? { code: r.error_code, message: r.error_message } : null,
    })),
  });
});

// Manual entry without a file (the Smart Ledger's Quick add). The body may carry the
// review-form fields, same shape as PATCH, so one call creates a filled entry; an empty
// body creates a blank one to fill in.
receiptsRouter.post("/manual", (req, res) => {
  const body = patchSchema.parse(req.body ?? {});
  validateEdits(body);
  const id = db.transaction(() => {
    const newId = Number(
      db
        .prepare(
          `INSERT INTO receipts (user_id, status, extraction_source, stage, progress, overall_confidence)
           VALUES (?, 'needs_review', 'manual', 'Ready for review', 100, 1)`
        )
        .run(currentUserId()).lastInsertRowid
    );
    if (Object.keys(body).length > 0) applyEdits(newId, getReceiptRow(newId)!, body);
    return newId;
  })();
  res.status(201).json(receiptDetail(getReceiptRow(id)!));
});

// ---------------------------------------------------------------------------
// Lists and bulk actions (registered before /:id)
// ---------------------------------------------------------------------------

const listSchema = z.object({
  status: z.string().optional(),
  from: z.string().refine(isRealDate).optional(),
  to: z.string().refine(isRealDate).optional(),
  memberId: z.coerce.number().int().positive().optional(),
  // Smart Ledger: hand-added entries that may qualify for relief but have no receipt yet.
  missingReceipt: z.literal("1").optional(),
});

receiptsRouter.get("/", (req, res) => {
  const q = listSchema.parse(req.query);
  const where = ["user_id = ?"];
  const params: unknown[] = [currentUserId()];
  if (q.status) {
    const statuses = q.status.split(",").map((s) => s.trim()).filter(Boolean);
    where.push(`status IN (${statuses.map(() => "?").join(",")})`);
    params.push(...statuses);
  }
  if (q.from) (where.push("receipt_date >= ?"), params.push(q.from));
  if (q.to) (where.push("receipt_date <= ?"), params.push(q.to));
  if (q.memberId) (where.push("patient_member_id = ?"), params.push(q.memberId));
  if (q.missingReceipt) where.push("file_id IS NULL");
  const rows = (
    db
      .prepare(`SELECT * FROM receipts WHERE ${where.join(" AND ")} ORDER BY COALESCE(receipt_date, created_at) DESC, id DESC`)
      .all(...params) as ReceiptRow[]
  ).filter((r) => !q.missingReceipt || reliefStatus(r) === "possible");
  res.json({ receipts: rows.map((r) => ({ ...receiptHeaderView(r), reliefStatus: reliefStatus(r), summary: summaryOf(r) })) });
});

const idsSchema = z.object({ receiptIds: z.array(z.number().int().positive()).min(1).max(200) });

receiptsRouter.post("/confirm-all", (req, res) => {
  const { receiptIds } = idsSchema.parse(req.body);
  const rows = [...new Set(receiptIds)].map((id) => getReceiptRow(id)).filter((r): r is ReceiptRow => r !== null);
  const ready = rows
    .filter((r) => r.status === "ready")
    .sort((a, b) => (a.receipt_date ?? "").localeCompare(b.receipt_date ?? "") || a.id - b.id);
  const results: { receiptId: number; ok: boolean; result?: unknown; error?: { code: string; message: string } }[] = [];
  for (const r of ready) {
    try {
      results.push({ receiptId: r.id, ok: true, result: checkReceipt(r.id) });
    } catch (err) {
      const e = err instanceof AppError ? err : new AppError(500, "internal_error", "check failed");
      results.push({ receiptId: r.id, ok: false, error: { code: e.code, message: e.message } });
    }
  }
  const skipped = receiptIds
    .filter((id) => !ready.some((r) => r.id === id))
    .map((id) => ({ receiptId: id, reason: getReceiptRow(id) ? `status is ${getReceiptRow(id)!.status}` : "not found" }));
  res.json({ results, skipped });
});

receiptsRouter.post("/recheck-pending", (_req, res) => {
  const rows = db
    .prepare(
      `SELECT DISTINCT r.* FROM receipts r JOIN claims c ON c.receipt_id = r.id
        WHERE r.user_id = ? AND c.status = 'pending' AND r.status = 'checked'
        ORDER BY r.receipt_date, r.id`
    )
    .all(currentUserId()) as ReceiptRow[];
  const changed: { receiptId: number; before: unknown; after: unknown }[] = [];
  for (const r of rows) {
    const before = summaryOf(r);
    checkReceipt(r.id);
    const after = summaryOf(getReceiptRow(r.id)!);
    if (JSON.stringify(before) !== JSON.stringify(after)) changed.push({ receiptId: r.id, before, after });
  }
  res.json({ rechecked: rows.length, changed });
});

// ---------------------------------------------------------------------------
// One receipt
// ---------------------------------------------------------------------------

receiptsRouter.get("/:id", (req, res) => {
  res.json(receiptDetail(requireReceipt(idOf(req.params.id))));
});

const sen = z.number().int().min(0);
const pastDate = z
  .string()
  .refine(isRealDate, "not a real calendar date (YYYY-MM-DD)")
  .refine((d) => d <= today(), "the date cannot be in the future");
const lineItemInput = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: z.number().int().min(1).max(10000),
  unitPriceSen: sen,
  amountSen: sen,
  expenseType: z.enum(EXPENSE_TYPES),
  flags: lineItemFlagsSchema.strict().default({}),
});
const patchSchema = z
  .object({
    documentType: documentTypeSchema.optional(),
    merchantName: z.string().trim().max(200).nullable().optional(),
    merchantRegNo: z.string().trim().max(100).nullable().optional(),
    merchantAddress: z.string().trim().max(500).nullable().optional(),
    receiptNo: z.string().trim().max(100).nullable().optional(),
    date: pastDate.optional(),
    dischargeDate: pastDate.nullable().optional(),
    patientMemberId: z.number().int().positive().nullable().optional(),
    payerName: z.string().trim().max(200).nullable().optional(),
    diagnosis: z.string().trim().max(500).nullable().optional(),
    subtotalSen: sen.nullable().optional(),
    taxSen: sen.nullable().optional(),
    discountSen: sen.nullable().optional(),
    roundingSen: roundingSen.nullable().optional(),
    totalSen: sen.optional(),
    paymentMethod: z.string().trim().max(100).nullable().optional(),
    preApprovalConfirmed: z.boolean().optional(),
    totalMismatchAccepted: z.boolean().optional(),
    acknowledgeWarnings: z.boolean().optional(),
    lineItems: z.array(lineItemInput).max(200).optional(),
  })
  .strict();

const HEADER_COLUMNS: Record<string, string> = {
  documentType: "document_type",
  merchantName: "merchant_name",
  merchantRegNo: "merchant_reg_no",
  merchantAddress: "merchant_address",
  receiptNo: "receipt_no",
  date: "receipt_date",
  dischargeDate: "discharge_date",
  patientMemberId: "patient_member_id",
  payerName: "payer_name",
  diagnosis: "diagnosis",
  subtotalSen: "subtotal_sen",
  taxSen: "tax_sen",
  discountSen: "discount_sen",
  roundingSen: "rounding_sen",
  totalSen: "total_sen",
  paymentMethod: "payment_method",
};

const sameItem = (old: LineItemRow, nu: z.infer<typeof lineItemInput>) =>
  old.description === nu.description &&
  old.quantity === nu.quantity &&
  old.unit_price_sen === nu.unitPriceSen &&
  old.amount_sen === nu.amountSen &&
  old.expense_type === nu.expenseType &&
  JSON.stringify(JSON.parse(old.flags_json)) === JSON.stringify(nu.flags);

type ReceiptEdits = z.infer<typeof patchSchema>;

/** Check an edit's references before anything is written. */
function validateEdits(body: ReceiptEdits): void {
  if (body.patientMemberId != null) {
    const m = getMember(body.patientMemberId);
    if (!m || m.archived) throw badRequest("invalid_member", "patientMemberId must be an active family member");
  }
}

/** Save review-form edits (header fields, flags, line items); the current check is cancelled. */
function applyEdits(id: number, r: ReceiptRow, body: ReceiptEdits): void {
  db.transaction(() => {
    invalidateCheck(id);
    const edited = new Set<string>(JSON.parse(r.user_edited_fields) as string[]);
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, col] of Object.entries(HEADER_COLUMNS)) {
      const value = (body as Record<string, unknown>)[key];
      if (value === undefined) continue;
      if ((r as unknown as Record<string, unknown>)[col] !== value) edited.add(key);
      sets.push(`${col} = ?`);
      params.push(value);
    }
    if (body.preApprovalConfirmed !== undefined) (sets.push("pre_approval_confirmed = ?"), params.push(body.preApprovalConfirmed ? 1 : 0));
    if (body.totalMismatchAccepted !== undefined) (sets.push("total_mismatch_accepted = ?"), params.push(body.totalMismatchAccepted ? 1 : 0));
    if (body.acknowledgeWarnings !== undefined) (sets.push("warnings_acknowledged = ?"), params.push(body.acknowledgeWarnings ? 1 : 0));
    // Saving the review form means the user has looked at the whole receipt.
    sets.push("overall_confidence = 1", "user_edited_fields = ?", "extraction_source = COALESCE(extraction_source, 'manual')");
    params.push(JSON.stringify([...edited]));
    if (r.status === "failed") sets.push("error_code = NULL", "error_message = NULL", "extraction_source = 'manual'");
    db.prepare(`UPDATE receipts SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`).run(...params, id);

    if (body.lineItems) {
      const old = getLineItems(id);
      db.prepare("DELETE FROM receipt_line_items WHERE receipt_id = ?").run(id);
      const insert = db.prepare(
        `INSERT INTO receipt_line_items (receipt_id, position, description, quantity, unit_price_sen, amount_sen, expense_type, flags_json, confidence, user_edited)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      body.lineItems.forEach((li, i) => {
        const prev = old[i];
        const unchanged = prev && sameItem(prev, li);
        insert.run(
          id,
          i,
          li.description,
          li.quantity,
          li.unitPriceSen,
          li.amountSen,
          li.expenseType,
          JSON.stringify(li.flags),
          unchanged ? prev.confidence : 1,
          unchanged ? prev.user_edited : 1
        );
      });
    }
    refreshStatus(id);
  })();
}

receiptsRouter.patch("/:id", (req, res) => {
  const id = idOf(req.params.id);
  const r = requireReceipt(id);
  const body = patchSchema.parse(req.body ?? {});
  if (r.status === "uploaded" || r.status === "extracting") throw conflict("receipt_busy", "the receipt is still being read");
  if (isLocked(id)) throw conflict("receipt_locked", "a claim was submitted or relief was kept for this receipt; it can no longer be edited");
  validateEdits(body);
  applyEdits(id, r, body);
  res.json(receiptDetail(getReceiptRow(id)!));
});

// Smart Ledger: attach the receipt to a hand-added entry. Its relief becomes confirmed and,
// if it was already checked, it is re-checked against confirmed usage. The typed fields stay.
receiptsRouter.post("/:id/attach", upload.single("file"), (req, res) => {
  const id = idOf(req.params.id);
  const r = requireReceipt(id);
  if (r.file_id) throw conflict("already_has_receipt", "this entry already has a receipt file");
  const file = req.file;
  if (!file) throw badRequest("no_file", "attach the receipt in the 'file' field");
  const mime = sniffMime(file.buffer);
  const sha256 = createHash("sha256").update(file.buffer).digest("hex");
  const existing = db
    .prepare("SELECT id FROM receipts WHERE user_id = ? AND sha256 = ? ORDER BY id LIMIT 1")
    .get(currentUserId(), sha256) as { id: number } | undefined;
  if (existing) {
    throw conflict("duplicate", `this file was already uploaded as receipt ${existing.id}`, { duplicateOf: existing.id });
  }
  const saved = saveFile(currentUserId(), file.buffer, file.originalname, mime, "receipt");
  try {
    db.transaction(() => {
      db.prepare("UPDATE receipts SET file_id = ?, sha256 = ?, file_name = ?, updated_at = datetime('now') WHERE id = ?").run(
        saved.id,
        sha256,
        file.originalname,
        id
      );
      if (r.status === "checked") checkReceipt(id);
    })();
  } catch (err) {
    deleteFileIfUnreferenced(saved.id);
    throw err;
  }
  res.json(receiptDetail(getReceiptRow(id)!));
});

receiptsRouter.post("/:id/confirm", (req, res) => {
  const id = idOf(req.params.id);
  requireReceipt(id);
  res.json(checkReceipt(id));
});

receiptsRouter.post("/:id/check", (req, res) => {
  const id = idOf(req.params.id);
  const r = requireReceipt(id);
  if (r.status !== "checked") throw conflict("not_checked", "confirm the receipt first");
  res.json(checkReceipt(id));
});

receiptsRouter.post("/:id/retry-extraction", (req, res) => {
  const id = idOf(req.params.id);
  const r = requireReceipt(id);
  if (r.status !== "failed" && r.status !== "needs_review") throw conflict("cannot_retry", `cannot re-read a receipt with status ${r.status}`);
  if (isLocked(id)) throw conflict("receipt_locked", "this receipt has a submitted claim or kept relief");
  if (!r.file_id) throw conflict("no_file", "a manually entered receipt has no file to read");
  db.transaction(() => {
    invalidateCheck(id);
    db.prepare("UPDATE receipts SET status = 'uploaded', stage = 'Uploading', progress = 10, error_code = NULL, error_message = NULL WHERE id = ?").run(id);
  })();
  enqueueExtraction([id]);
  res.status(202).json(receiptDetail(getReceiptRow(id)!));
});

receiptsRouter.delete("/:id", (req, res) => {
  const id = idOf(req.params.id);
  const r = requireReceipt(id);
  if (isLocked(id)) throw conflict("receipt_locked", "this receipt has a submitted claim or kept relief");
  db.prepare("DELETE FROM receipts WHERE id = ?").run(id);
  if (r.file_id) deleteFileIfUnreferenced(r.file_id);
  res.json({ deleted: true, id });
});
