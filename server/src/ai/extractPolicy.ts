/**
 * Background job: read uploaded handbook / insurance documents with ILMU AI and save a draft
 * policy version. Progress is written to extraction_jobs so the page can poll it.
 * When AI fails and every document is a known demo file, the offline demo result is used.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { env } from "../config/env.js";
import { today } from "../lib/dates.js";
import { AppError } from "../lib/errors.js";
import { chatJson, IlmuError, type AiAttachment } from "./ilmuClient.js";
import { buildPolicyPrompts } from "./policyPrompts.js";
import {
  diffPolicies,
  normalizePolicy,
  parseRelaxedPolicy,
  type DiffEntry,
  type MissingField,
  type PolicyConflict,
  type PolicyWarning,
  type UploadedDoc,
} from "./normalizePolicy.js";
import {
  demoDocuments,
  getActiveVersion,
  getDocumentRow,
  insertDraftVersion,
  loadDefaultPolicy,
  type PolicyConfig,
  type PolicyDocumentRow,
  type PolicyKind,
} from "../services/policyStore.js";

export const MAX_POLICY_DOCUMENTS = 10;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_PDF_PAGES = 30;
/** Hard stop for one extraction, so a stalled stream cannot block the page forever. */
const JOB_TIMEOUT_MS = 5 * 60 * 1000;

export interface ExtractionResult {
  draftVersionId: number;
  config: PolicyConfig;
  conflicts: PolicyConflict[];
  missing: MissingField[];
  warnings: PolicyWarning[];
  diff: DiffEntry[];
}

export interface ExtractionJobView {
  id: string;
  kind: PolicyKind;
  status: "queued" | "running" | "succeeded" | "failed";
  stage: string | null;
  progress: number;
  usedFallback: boolean;
  error?: { code: string; message: string };
  result?: ExtractionResult;
}

const HUMAN_ERRORS: Record<string, string> = {
  ai_not_configured: "ILMU AI is not configured. Add ILMU_API_KEY to server/.env, or edit the settings manually.",
  ai_auth_failed: "ILMU AI rejected the API key. Check ILMU_API_KEY in server/.env, or edit the settings manually.",
  ai_no_balance: "Your ILMU account has no balance left. Top up, or edit the settings manually.",
  ai_model_not_allowed: "This ILMU key cannot use the document model. Check ILMU_DOC_MODEL, or edit the settings manually.",
  rate_limit_exceeded: "ILMU AI is busy right now. Try again in a minute, or edit the settings manually.",
  ai_timeout: "ILMU AI took too long to read the documents. Try fewer files, or edit the settings manually.",
  ai_network_error: "ILMU AI could not be reached. Try again later, or edit the settings manually.",
  ai_upstream_error: "ILMU AI had a problem reading the documents. Try again later, or edit the settings manually.",
  ai_invalid_output: "ILMU AI returned a result that could not be read. Try again, or edit the settings manually.",
  ai_bad_request: "ILMU AI could not accept these documents. Try fewer or smaller files, or edit the settings manually.",
  attachments_too_large: "The documents are too large to read together (25 MB in total). Remove some files.",
  pdf_too_many_pages: "A PDF has more than 30 pages. Upload only the benefits section of the document.",
  too_many_documents: "Read at most 10 documents at a time.",
  document_missing: "One of the documents could not be found. Upload it again.",
  internal_error: "Something went wrong while reading the documents. Try again, or edit the settings manually.",
};

// ---------------------------------------------------------------------------
// Job rows
// ---------------------------------------------------------------------------

interface JobRow {
  id: string;
  kind: PolicyKind;
  status: ExtractionJobView["status"];
  stage: string | null;
  progress: number;
  input_ids: string;
  result_json: string | null;
  error_code: string | null;
  error_message: string | null;
  used_fallback: number;
}

export function findRunningJob(kind: PolicyKind): string | null {
  const row = db
    .prepare("SELECT id FROM extraction_jobs WHERE user_id = ? AND kind = ? AND status IN ('queued','running') LIMIT 1")
    .get(currentUserId(), kind) as { id: string } | undefined;
  return row?.id ?? null;
}

export function createExtractionJob(kind: PolicyKind, documentIds: string[]): string {
  const id = randomBytes(12).toString("hex");
  db.prepare(
    `INSERT INTO extraction_jobs (id, user_id, kind, status, stage, progress, input_ids)
     VALUES (?, ?, ?, 'queued', 'Queued', 0, ?)`
  ).run(id, currentUserId(), kind, JSON.stringify(documentIds));
  return id;
}

export function getJobView(kind: PolicyKind, jobId: string): ExtractionJobView | null {
  const row = db
    .prepare("SELECT * FROM extraction_jobs WHERE id = ? AND user_id = ? AND kind = ?")
    .get(jobId, currentUserId(), kind) as JobRow | undefined;
  if (!row) return null;
  const view: ExtractionJobView = {
    id: row.id,
    kind: row.kind,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    usedFallback: row.used_fallback === 1,
  };
  if (row.status === "failed") {
    view.error = { code: row.error_code ?? "internal_error", message: row.error_message ?? HUMAN_ERRORS.internal_error };
  }
  if (row.status === "succeeded" && row.result_json) view.result = JSON.parse(row.result_json) as ExtractionResult;
  return view;
}

function setStage(jobId: string, stage: string, progress: number): void {
  db.prepare("UPDATE extraction_jobs SET stage = ?, progress = ? WHERE id = ?").run(stage, progress, jobId);
}

function failJob(jobId: string, code: string, message?: string): void {
  db.prepare(
    `UPDATE extraction_jobs SET status = 'failed', stage = 'Failed', error_code = ?, error_message = ?, finished_at = datetime('now')
      WHERE id = ?`
  ).run(code, message ?? HUMAN_ERRORS[code] ?? HUMAN_ERRORS.internal_error, jobId);
}

/** Jobs left queued/running by a server restart can never finish; fail them on startup. */
export function failInterruptedJobs(): void {
  db.prepare(
    `UPDATE extraction_jobs SET status = 'failed', stage = 'Failed', error_code = 'interrupted',
            error_message = 'The server restarted while reading. Please try again.', finished_at = datetime('now')
      WHERE status IN ('queued','running')`
  ).run();
}

// ---------------------------------------------------------------------------
// Running a job
// ---------------------------------------------------------------------------

class JobError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Rough PDF page count from the page objects; good enough to enforce ILMU's 30-page limit. */
export function countPdfPages(buffer: Buffer): number {
  const text = buffer.toString("latin1");
  return (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

function toUploadedDoc(row: PolicyDocumentRow): UploadedDoc {
  return {
    id: row.id,
    fileName: row.original_name,
    title: row.title,
    issuedOn: row.issued_on,
    precedence: row.precedence,
    sha256: row.sha256,
  };
}

export function startExtraction(kind: PolicyKind, jobId: string): void {
  setImmediate(() => {
    runPolicyExtraction(kind, jobId).catch((err) => {
      console.error("[extract] job crashed", err);
      failJob(jobId, "internal_error");
    });
  });
}

export async function runPolicyExtraction(kind: PolicyKind, jobId: string): Promise<void> {
  const job = db.prepare("SELECT input_ids FROM extraction_jobs WHERE id = ?").get(jobId) as
    | { input_ids: string }
    | undefined;
  if (!job) return;
  db.prepare("UPDATE extraction_jobs SET status = 'running', started_at = datetime('now') WHERE id = ?").run(jobId);
  // A reset deletes the job row; a completion arriving after it must not write anything.
  const jobAlive = (): boolean => {
    const row = db.prepare("SELECT status FROM extraction_jobs WHERE id = ?").get(jobId) as { status: string } | undefined;
    return row !== undefined;
  };
  const guardedStage = (stage: string, progress: number): void => {
    if (jobAlive()) setStage(jobId, stage, progress);
  };

  try {
    // 1. Preparing documents
    guardedStage("Preparing documents", 10);
    const ids = JSON.parse(job.input_ids) as string[];
    if (ids.length === 0 || ids.length > MAX_POLICY_DOCUMENTS) throw new JobError("too_many_documents");
    const rows = ids.map((id) => getDocumentRow(kind, id));
    if (rows.some((r) => r === null)) throw new JobError("document_missing");
    const sorted = (rows as PolicyDocumentRow[]).sort(
      (a, b) => a.precedence - b.precedence || (a.issued_on ?? "").localeCompare(b.issued_on ?? "")
    );
    const docs = sorted.map(toUploadedDoc);

    // 2. Reading with ILMU AI (or the offline demo result)
    let raw: unknown;
    let usedFallback = false;
    let aiModel: string | null = null;
    try {
      const attachments = loadAttachments(sorted);
      guardedStage(`Reading ${docs.length} document${docs.length === 1 ? "" : "s"} with ILMU AI`, 30);
      const { system, user } = buildPolicyPrompts(kind, docs, today());
      const res = await withTimeout(
        chatJson(
          {
            model: env.ILMU_DOC_MODEL,
            system,
            user,
            attachments,
            stream: true,
            reasoningEffort: "medium",
            maxTokens: 16000,
          },
          parseRelaxedPolicy
        ),
        JOB_TIMEOUT_MS
      );
      raw = res.data;
      aiModel = res.model;
    } catch (err) {
      const code = err instanceof IlmuError || err instanceof JobError ? err.code : "internal_error";
      if (!(err instanceof IlmuError) && !(err instanceof JobError)) console.error("[extract] AI step failed", err);
      const fallback = fallbackConfig(kind, docs);
      if (!fallback) throw new JobError(code);
      console.log(`[extract] ${kind}: using offline demo result (${code})`);
      raw = fallback;
      usedFallback = true;
    }
    guardedStage(`Reading ${docs.length} document${docs.length === 1 ? "" : "s"} with ILMU AI`, 70);

    // 3. Checking the rules
    guardedStage("Checking the rules", 80);
    const normalized = normalizePolicy(kind, raw, docs);

    // 4. Comparing with your current settings
    guardedStage("Comparing with your current settings", 90);
    const active = getActiveVersion(kind);
    const diff = diffPolicies(kind, active?.config ?? null, normalized.config);

    // 5. Done
    if (!jobAlive()) return; // the job was reset away: stop without writing its result
    const draft = insertDraftVersion(kind, normalized.config, usedFallback ? "fallback" : "ai", {
      documentIds: docs.map((d) => d.id),
      aiModel,
      extractionJobId: jobId,
    });
    const result: ExtractionResult = {
      draftVersionId: draft.id,
      config: normalized.config,
      conflicts: normalized.conflicts,
      missing: normalized.missing,
      warnings: normalized.warnings,
      diff,
    };
    db.prepare(
      `UPDATE extraction_jobs SET status = 'succeeded', stage = 'Done', progress = 100, used_fallback = ?,
              result_json = ?, finished_at = datetime('now') WHERE id = ?`
    ).run(usedFallback ? 1 : 0, JSON.stringify(result), jobId);
  } catch (err) {
    if (err instanceof JobError || err instanceof AppError) {
      if (jobAlive()) failJob(jobId, err.code, err instanceof AppError ? err.message : undefined);
    } else {
      console.error("[extract] job failed", err);
      if (jobAlive()) failJob(jobId, "internal_error");
    }
  }
}

function loadAttachments(rows: PolicyDocumentRow[]): AiAttachment[] {
  let total = 0;
  return rows.map((row) => {
    const storage = db.prepare("SELECT storage_name FROM files WHERE id = ?").get(row.file_id) as
      | { storage_name: string }
      | undefined;
    if (!storage) throw new JobError("document_missing");
    let data: Buffer;
    try {
      data = readFileSync(path.join(env.JIMATKU_UPLOAD_DIR, storage.storage_name));
    } catch {
      throw new JobError("document_missing");
    }
    total += data.length;
    if (total > MAX_TOTAL_BYTES) throw new JobError("attachments_too_large");
    if (row.mime === "application/pdf" && countPdfPages(data) > MAX_PDF_PAGES) throw new JobError("pdf_too_many_pages");
    return { mime: row.mime as AiAttachment["mime"], data, name: row.original_name };
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IlmuError(503, "ai_timeout", "extraction timed out", true)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Offline demo fallback
// ---------------------------------------------------------------------------

/**
 * The bundled demo config, re-pointed at the uploaded documents, when DEMO_FALLBACK is on and
 * every uploaded document is one of the demo files (matched by SHA-256, not by name).
 */
export function fallbackConfig(kind: PolicyKind, docs: UploadedDoc[]): Record<string, unknown> | null {
  if (!env.DEMO_FALLBACK || docs.length === 0) return null;
  const demo = demoDocuments(kind);
  const demoNameBySha = new Map(demo.map((d) => [d.sha256, d.fileName]));
  if (!docs.every((d) => demoNameBySha.has(d.sha256))) return null;

  const config = structuredClone(loadDefaultPolicy(kind)) as unknown as Record<string, unknown>;
  const defaultDocs = config.documents as { id: string; fileName: string }[];
  // default document id -> uploaded document
  const byDefaultId = new Map<string, UploadedDoc>();
  for (const d of docs) {
    const demoName = demoNameBySha.get(d.sha256);
    const def = defaultDocs.find((x) => x.fileName === demoName);
    if (def) byDefaultId.set(def.id, d);
  }

  const repoint = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(repoint);
    if (typeof node !== "object" || node === null) return;
    const o = node as Record<string, unknown>;
    if (Array.isArray(o.source)) {
      for (const c of o.source as { documentId: string; fileName: string }[]) {
        const up = byDefaultId.get(c.documentId);
        if (up) {
          c.documentId = up.id;
          c.fileName = up.fileName;
        }
      }
    }
    for (const [k, v] of Object.entries(o)) if (k !== "source") repoint(v);
  };
  repoint(config);

  const conflicts: unknown[] = [];
  if (kind === "company") {
    const idOf = (defaultId: string) => byDefaultId.get(defaultId)?.id ?? defaultId;
    conflicts.push({
      path: "benefits.optical.annualLimitSen",
      values: [
        { value: 30000, documentId: idOf("doc_handbook"), quote: "RM300 per benefit year." },
        { value: 30000, documentId: idOf("doc_glance"), quote: "Optical RM300" },
        { value: 40000, documentId: idOf("doc_memo"), quote: "RM400 per benefit year" },
      ],
      chosen: 40000,
      reason: "HR Memo HR-MEMO-2026-014 (16 Jun 2026) amends Handbook 7.5 and prevails",
    });
  }
  return { ...config, conflicts, missing: [] };
}
