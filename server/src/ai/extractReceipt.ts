/**
 * Read one receipt with ILMU AI (classify it, then extract it), fall back to the bundled example data
 * for the demo files when AI is unavailable, and run at most 3 receipts at a time.
 */
import { currentUserId, runAsUser } from "../lib/userContext.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { today } from "../lib/dates.js";
import { expenseTypeList } from "../config/policyCatalog.js";
import { getReliefTable } from "../config/reliefs.js";
import type { ExtractedReceipt } from "../config/policyTypes.js";
import { chatJson, IlmuError, type AiAttachment } from "./ilmuClient.js";
import { parseReceiptExtraction } from "./normalizeReceipt.js";
import { classifyReceipt, kindRules, type ReceiptKind } from "./receiptKinds.js";
import { activeMembers, failReceipt, getReceiptRow, saveExtraction, setStage } from "../services/receipts.js";

const HUMAN: Record<string, string> = {
  ai_not_configured: "ILMU AI is not configured. Add ILMU_API_KEY to server/.env, or enter the receipt manually.",
  ai_auth_failed: "ILMU AI rejected the API key. Check ILMU_API_KEY in server/.env, or enter the receipt manually.",
  ai_no_balance: "Your ILMU account has no balance left. Top up, or enter the receipt manually.",
  rate_limit_exceeded: "ILMU AI is busy. Retry in a minute, or enter the receipt manually.",
  ai_timeout: "ILMU AI took too long to read this receipt. Retry, or enter it manually.",
  ai_network_error: "ILMU AI could not be reached. Retry later, or enter the receipt manually.",
  ai_upstream_error: "ILMU AI had a problem reading this receipt. Retry, or enter it manually.",
  ai_invalid_output: "ILMU AI could not read this receipt clearly. Retry, or enter it manually.",
  pdf_too_many_pages: "This PDF has too many pages. Upload just the receipt page.",
  attachments_too_large: "This file is too large for ILMU AI. Upload a smaller photo.",
  file_missing: "The uploaded file is missing. Upload it again.",
  internal_error: "Something went wrong while reading this receipt. Retry, or enter it manually.",
};

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM = `You extract data from Malaysian receipts, tax invoices and hospital bills for an expense-claims app. Return JSON only, one object with exactly these keys:
documentType, merchant {name, registrationNo, address}, receiptNo, date, dischargeDate, patientName, payerName, diagnosis, currency, lineItems[], subtotalSen, taxSen, discountSen, roundingSen, totalSen, paymentMethod, overallConfidence, warnings[].

Rules:
1. Copy text exactly as printed. Do not invent anything. Use null when a field is not on the document.
2. Money in integer sen (RM12.30 -> 1230). Each line item: description, quantity (integer, default 1), unitPriceSen, amountSen (= the line total as printed), expenseType, flags, confidence (0-1).
   amountSen is the amount printed to the right on the same line as the item, never a unit price or a litre figure. Detail lines under an item (litres x price, weight, "2 x 5.00") are never line items.
   Bill-level amounts are never line items: discountSen = every discount, voucher, rebate or subsidy taken off, added together, as a positive number (never the amount paid or the total); taxSen = SST, service tax or service charge added on top of the items (also fill it when the receipt says the tax is already included); roundingSen = the rounding adjustment exactly as printed, NEGATIVE when rounded down ("Rounding Adj -0.02" -> -2, "Rounding 0.01" -> 1).
3. Dates: Malaysian receipts print DD/MM/YYYY. Return YYYY-MM-DD, or null when no date is printed: never fill in today's date. For hospital bills, date = admission date and dischargeDate = discharge date.
4. documentType: one of receipt, tax_invoice, official_receipt, hospital_bill, quotation, payment_slip, not_a_receipt.
5. patientName: the patient/child/member/customer the service was for, if printed. payerName: "Paid by" if printed.
6. expenseType must be one of: {{EXPENSE_TYPES}}.
   Classification guidance:
   - A consultation at a dentist is dental_routine. Consultation/administration at a vaccination-only visit is vaccination.
   - Medicine dispensed at a doctor's visit is prescribed_medication (flags.prescribed=true). Medicine bought at a pharmacy without a visit is otc_medication.
   - Lab tests in a screening package are health_screening or lab_test; lab work during an admission is hospital_supplies_services.
   - Inpatient medication and lab investigations on a hospital bill are hospital_supplies_services.
   - Gym membership and joining fees are sports_membership; clothing and shoes are sports_attire.
   - Laptops, tablets and phones are computer_device; sleeves, cases and chargers are device_accessory; warranties are extended_warranty.
   - Kindergarten/childcare tuition, meals and activity fees are childcare_fee.
   - Admission tickets to parks, zoos, museums and attractions are tourist_attraction_entry; parking is parking.
7. flags (only set a flag when the document supports it; omit it otherwise): prescribed, accidentRelated, cosmetic, seriousDisease (set true or false when a diagnosis is printed: true only for {{SERIOUS_DISEASES}}), learningDisability, panelProvider (true only if the document says panel/GL/cashless), registeredProvider (true when a clinic/dental/KKLIU/KKM/KPM/JKM/MDC registration number is printed).
8. Check your arithmetic: items - discountSen + taxSen + roundingSen should equal totalSen (leave taxSen out of that sum when it is already included in the prices). If it does not, check which amounts you read, then copy what is printed.
9. flags.cancerTreatment: true only when the document explicitly identifies treatment for cancer. A serious disease alone (such as renal failure or a heart attack) does not establish cancer. Omit when unknown.
10. warnings: only problems that stop you reading the document reliably, otherwise []. These are: anything unclear (blurry, cut off, handwritten amounts, multiple receipts in one photo, foreign currency).
    Do NOT add warnings about arithmetic, date format, today's date, "RM" versus "MYR", or the type of document. Never comment on these rules, on what you ignored, on the family list, or to confirm that amounts are correct. Write money in warnings as RM12.30, never in sen.`;

export function buildReceiptPrompt(kind: ReceiptKind | null = null): { system: string; user: string } {
  const types = expenseTypeList.map((t) => `${t.value} (${t.group}: ${t.label})`).join("; ");
  const serious =
    getReliefTable(2026)
      ?.pools.flatMap((p) => p.items)
      .find((i) => i.code === "MED_SERIOUS_DISEASE")?.seriousDiseaseList?.join(", ") ?? "the LHDN serious-disease list";
  const family = activeMembers()
    .map((m) => `${m.name} (${m.relationship})`)
    .join(", ");
  const extra = kindRules(kind);
  const general = SYSTEM.replace("{{EXPENSE_TYPES}}", types).replace("{{SERIOUS_DISEASES}}", serious);
  return {
    system: extra ? `${general}\n\nExtra rules for this receipt:\n${extra}` : general,
    user: `Extract this document. Family members on this account: ${family}. Today is ${today()}.`,
  };
}

// ---------------------------------------------------------------------------
// Offline fallback for the example receipts
// ---------------------------------------------------------------------------

let examples: { fileName: string; sha256: string; extraction: ExtractedReceipt }[] | null = null;
export function exampleReceipts() {
  examples ??= (
    JSON.parse(readFileSync(new URL("../config/defaults/example-receipts.json", import.meta.url), "utf8")) as {
      receipts: { title: string; headline?: boolean; url: string; fileName: string; sha256: string; extraction: ExtractedReceipt }[];
    }
  ).receipts;
  return examples as { title: string; headline?: boolean; url: string; fileName: string; sha256: string; extraction: ExtractedReceipt }[];
}

function fallbackFor(sha256: string | null): ExtractedReceipt | null {
  if (!env.DEMO_FALLBACK || !sha256) return null;
  const hit = exampleReceipts().find((e) => e.sha256 === sha256);
  return hit ? parseReceiptExtraction(hit.extraction) : null;
}

// ---------------------------------------------------------------------------
// One receipt
// ---------------------------------------------------------------------------

/** Identity of the entry an extraction was started for, so a stale completion cannot
 *  overwrite a different entry that reuses the id after a reset. */
interface JobOrigin {
  fileId: string | null;
  sha256: string | null;
}

function extractionStillCurrent(receiptId: number, origin: JobOrigin): boolean {
  const row = getReceiptRow(receiptId);
  return (
    row !== null &&
    row.file_id === origin.fileId &&
    row.sha256 === origin.sha256 &&
    (row.status === "uploaded" || row.status === "extracting")
  );
}

/** With `saved`, a bundled example uses its saved reading straight away instead of ILMU AI. */
export async function extractReceipt(receiptId: number, saved = false): Promise<void> {
  const r = getReceiptRow(receiptId);
  if (!r) return;
  const origin: JobOrigin = { fileId: r.file_id, sha256: r.sha256 };
  // A reset (or any replacement of the entry) invalidates this job: drop it instead of
  // overwriting whatever now lives at this receipt id.
  const guard = (): boolean => {
    if (extractionStillCurrent(receiptId, origin)) return true;
    console.log(`[receipt] extraction for receipt ${receiptId} discarded: the entry was replaced or reset`);
    return false;
  };
  if (!guard()) return;
  setStage(receiptId, "extracting", "Reading receipt", 40);
  try {
    // Outer ceiling: whatever chatJson does (retries, repair calls, a stalled body), a
    // receipt worker is never occupied for longer than this.
    const file = r.file_id
      ? (db.prepare("SELECT mime, storage_name FROM files WHERE id = ?").get(r.file_id) as { mime: string; storage_name: string } | undefined)
      : undefined;
    let extraction: ExtractedReceipt;
    let source: "ai" | "fallback" = "ai";
    let model: string | null = null;
    const ready = saved ? fallbackFor(r.sha256) : null;
    if (ready) {
      extraction = ready;
      source = "fallback";
    } else try {
      if (!file) throw new IlmuError(404, "file_missing", "file missing");
      let data: Buffer;
      try {
        data = readFileSync(path.join(env.JIMATKU_UPLOAD_DIR, file.storage_name));
      } catch {
        throw new IlmuError(404, "file_missing", "file missing");
      }
      const attachment: AiAttachment = { mime: file.mime as AiAttachment["mime"], data, name: r.file_name ?? "receipt" };
      const read = async () => {
        const { kind } = await classifyReceipt(attachment, env.ILMU_RECEIPT_MODEL);
        const { system, user } = buildReceiptPrompt(kind);
        return chatJson(
          {
            model: env.ILMU_RECEIPT_MODEL,
            system,
            user,
            attachments: [attachment],
            reasoningEffort: "low",
            stream: false,
            maxTokens: 4000,
            timeoutMs: 60000,
          },
          parseReceiptExtraction
        );
      };
      const res = await withTimeout(read(), RECEIPT_JOB_TIMEOUT_MS);
      extraction = res.data;
      model = res.model;
    } catch (err) {
      const code = err instanceof IlmuError ? err.code : err instanceof TimeoutSignal ? "ai_timeout" : "internal_error";
      if (!(err instanceof IlmuError) && !(err instanceof TimeoutSignal)) console.error("[receipt] extraction failed", err);
      const fb = code === "file_missing" ? null : fallbackFor(r.sha256);
      if (!fb) {
        if (guard()) failReceipt(receiptId, code, HUMAN[code] ?? HUMAN.internal_error);
        return;
      }
      extraction = fb;
      source = "fallback";
    }
    if (!guard()) return;
    setStage(receiptId, "extracting", "Categorising items", 70);
    setStage(receiptId, "extracting", "Checking details", 90);
    saveExtraction(receiptId, extraction, source, model);
  } catch (err) {
    console.error("[receipt] could not save extraction", err);
    if (guard()) failReceipt(receiptId, "internal_error", HUMAN.internal_error);
  }
}

/** Marker for the outer ceiling below; distinct from IlmuError so the original code wins. */
class TimeoutSignal extends Error {
  constructor() {
    super("receipt extraction exceeded its overall time limit");
  }
}

/** Hard stop for one receipt extraction: a receipt worker can never be held longer. */
const RECEIPT_JOB_TIMEOUT_MS = 3 * 60 * 1000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutSignal()), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Queue: at most 3 AI calls at once
// ---------------------------------------------------------------------------

const MAX_CONCURRENT = 3;
const queue: { id: number; userId: number; saved: boolean }[] = [];
let running = 0;
const idleWaiters: (() => void)[] = [];

export function enqueueExtraction(receiptIds: number[], saved = false): void {
  // A worker may pick this up while serving another profile's request, so carry the profile along.
  const userId = currentUserId();
  queue.push(...receiptIds.map((id) => ({ id, userId, saved })));
  setImmediate(pump);
}

/** Drop everything still waiting for a worker: a reset invalidated those receipts. */
export function cancelQueuedExtractions(): void {
  queue.length = 0;
}

/** Drop this profile's queued receipts (the profile is being deleted or reset). */
export function cancelQueuedExtractionsFor(userId: number): void {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].userId === userId) queue.splice(i, 1);
}

function pump(): void {
  while (running < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    running += 1;
    runAsUser(job.userId, () => extractReceipt(job.id, job.saved)).finally(() => {
      running -= 1;
      if (running === 0 && queue.length === 0) idleWaiters.splice(0).forEach((fn) => fn());
      pump();
    });
  }
}

/** Resolves when no extraction is queued or running (used by tests and the smoke script). */
export function extractionIdle(): Promise<void> {
  if (running === 0 && queue.length === 0) return Promise.resolve();
  return new Promise((resolve) => idleWaiters.push(resolve));
}

/** Receipts left uploaded/extracting by a restart are failed so the user can retry. */
export function failInterruptedReceipts(): void {
  db.prepare(
    `UPDATE receipts SET status = 'failed', stage = 'Failed', error_code = 'interrupted',
            error_message = 'The server restarted while reading this receipt. Retry, or enter it manually.'
      WHERE status IN ('uploaded','extracting')`
  ).run();
}
