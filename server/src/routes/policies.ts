import { Router, type Request } from "express";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { AppError, badRequest, conflict, notFound } from "../lib/errors.js";
import { deleteFileIfUnreferenced, saveFile, sniffMime, upload } from "../lib/files.js";
import { isRealDate } from "../lib/dates.js";
import { validatePolicy } from "../config/policySchemas.js";
import { catalogFor } from "../config/policyCatalog.js";
import { diffPolicies, markUserEdits } from "../ai/normalizePolicy.js";
import {
  createExtractionJob,
  findRunningJob,
  getJobView,
  MAX_POLICY_DOCUMENTS,
  startExtraction,
} from "../ai/extractPolicy.js";
import {
  activateVersion,
  documentJson,
  filePurposeFor,
  findDocumentBySha,
  getActiveVersion,
  getDocumentRow,
  getVersion,
  insertDraftVersion,
  isPolicyKind,
  listDocumentRows,
  listVersions,
  loadDefaultPolicy,
  summarizeConfig,
  templateConfig,
  updateDraftConfig,
  type PolicyKind,
  type PolicyVersion,
} from "../services/policyStore.js";

export const policiesRouter = Router();

function kindOf(req: Request): PolicyKind {
  const kind = String(req.params.kind);
  if (!isPolicyKind(kind)) throw notFound("not_found", `unknown policy kind '${kind}'`);
  return kind;
}

function versionIdOf(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("invalid_id", "version id must be a positive integer");
  return id;
}

function versionMeta(v: PolicyVersion) {
  return {
    id: v.id,
    version: v.version,
    status: v.status,
    source: v.source,
    createdAt: v.createdAt,
    activatedAt: v.activatedAt,
    documentIds: v.documentIds,
    summary: summarizeConfig(v.kind, v.config),
  };
}

function requireValid(kind: PolicyKind, config: unknown) {
  const result = validatePolicy(kind, config);
  if (!result.ok) {
    throw new AppError(422, "policy_invalid", "the settings have errors; fix the highlighted fields", result.errors);
  }
  return result.config;
}

// GET /:kind/catalog: parameters for the manual editor
policiesRouter.get("/:kind/catalog", (req, res) => {
  res.json(catalogFor(kindOf(req)));
});

// GET /:kind/template: blank but valid config
policiesRouter.get("/:kind/template", (req, res) => {
  res.json({ config: templateConfig(kindOf(req)) });
});

// GET /:kind/versions
policiesRouter.get("/:kind/versions", (req, res) => {
  res.json({ versions: listVersions(kindOf(req)).map(versionMeta) });
});

// GET /:kind/versions/:id
policiesRouter.get("/:kind/versions/:id", (req, res) => {
  const kind = kindOf(req);
  const v = getVersion(kind, versionIdOf(req.params.id));
  if (!v) throw notFound("version_not_found", "policy version not found");
  res.json({ ...versionMeta(v), config: v.config });
});

// GET /:kind/versions/:id/diff?from=<versionId>: what changed from that version to this one
policiesRouter.get("/:kind/versions/:id/diff", (req, res) => {
  const kind = kindOf(req);
  const to = getVersion(kind, versionIdOf(req.params.id));
  const from = getVersion(kind, versionIdOf(String(req.query.from)));
  if (!to || !from) throw notFound("version_not_found", "policy version not found");
  res.json({ changes: diffPolicies(kind, from.config, to.config) });
});

// POST /:kind/versions/:id/activate
policiesRouter.post("/:kind/versions/:id/activate", (req, res) => {
  const kind = kindOf(req);
  const v = getVersion(kind, versionIdOf(req.params.id));
  if (!v) throw notFound("version_not_found", "policy version not found");
  requireValid(kind, v.config);
  const { pendingReceiptsAffected } = activateVersion(kind, v.id);
  res.json({ activated: true, versionId: v.id, version: v.version, pendingReceiptsAffected });
});

// POST /:kind/drafts { from: "active" | "template" | versionId }
const draftFromSchema = z.object({
  from: z.union([z.literal("active"), z.literal("template"), z.number().int().positive(), z.string().regex(/^\d+$/)]),
});
policiesRouter.post("/:kind/drafts", (req, res) => {
  const kind = kindOf(req);
  const { from } = draftFromSchema.parse(req.body);
  let config;
  let documentIds: string[] = [];
  if (from === "template") {
    config = templateConfig(kind);
  } else {
    const base = from === "active" ? getActiveVersion(kind) : getVersion(kind, Number(from));
    if (!base) throw notFound("version_not_found", "no version to copy from");
    config = structuredClone(base.config);
    documentIds = base.documentIds;
  }
  const draft = insertDraftVersion(kind, config, "manual", { documentIds });
  res.status(201).json({ ...versionMeta(draft), config: draft.config });
});

// PUT /:kind/draft/:versionId (full config)
policiesRouter.put("/:kind/draft/:versionId", (req, res) => {
  const kind = kindOf(req);
  const v = getVersion(kind, versionIdOf(req.params.versionId));
  if (!v) throw notFound("version_not_found", "policy version not found");
  if (v.status !== "draft") throw conflict("version_not_draft", "only a draft can be edited; create a new draft first");
  const valid = requireValid(kind, req.body);
  const marked = markUserEdits(kind, v.config, valid);
  updateDraftConfig(v.id, marked);
  const saved = getVersion(kind, v.id)!;
  const active = getActiveVersion(kind);
  res.json({ ...versionMeta(saved), config: saved.config, diffVsActive: diffPolicies(kind, active?.config ?? {}, saved.config) });
});

// POST /:kind/reset-demo: new active version from the bundled demo config
policiesRouter.post("/:kind/reset-demo", (req, res) => {
  const kind = kindOf(req);
  const draft = insertDraftVersion(kind, loadDefaultPolicy(kind), "seed");
  const { pendingReceiptsAffected } = activateVersion(kind, draft.id);
  const v = getVersion(kind, draft.id)!;
  res.json({ activated: true, ...versionMeta(v), config: v.config, pendingReceiptsAffected });
});

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

policiesRouter.post(
  "/:kind/documents",
  upload.array("files", MAX_POLICY_DOCUMENTS),
  asyncHandler(async (req, res) => {
    const kind = kindOf(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw badRequest("no_files", "attach 1 to 10 files in the 'files' field");

    // Check every file before saving any, so a bad file saves nothing.
    const checked = files.map((f) => ({
      file: f,
      mime: sniffMime(f.buffer),
      sha256: createHash("sha256").update(f.buffer).digest("hex"),
    }));

    const savedFileIds: string[] = [];
    const savedDocIds: string[] = [];
    const uploaded: (ReturnType<typeof documentJson> & { duplicate: boolean })[] = [];
    try {
      let nextPrecedence =
        (
          db
            .prepare("SELECT COALESCE(MAX(precedence), 0) AS p FROM policy_documents WHERE user_id = ? AND kind = ?")
            .get(currentUserId(), kind) as { p: number }
        ).p + 1;
      for (const { file, mime, sha256 } of checked) {
        const existing = findDocumentBySha(kind, sha256);
        if (existing) {
          uploaded.push({ ...documentJson(existing), duplicate: true });
          continue;
        }
        const saved = saveFile(currentUserId(), file.buffer, file.originalname, mime, filePurposeFor(kind));
        savedFileIds.push(saved.id);
        const docId = randomBytes(12).toString("hex");
        const title = path.parse(file.originalname).name || file.originalname;
        db.prepare(
          `INSERT INTO policy_documents (id, user_id, kind, file_id, title, issued_on, precedence)
           VALUES (?, ?, ?, ?, ?, NULL, ?)`
        ).run(docId, currentUserId(), kind, saved.id, title, nextPrecedence++);
        savedDocIds.push(docId);
        uploaded.push({ ...documentJson(getDocumentRow(kind, docId)!), duplicate: false });
      }
    } catch (err) {
      for (const id of savedDocIds) db.prepare("DELETE FROM policy_documents WHERE id = ?").run(id);
      for (const id of savedFileIds) deleteFileIfUnreferenced(id);
      throw err;
    }

    res.status(201).json({ uploaded, documents: listDocumentRows(kind).map(documentJson) });
  })
);

const patchDocumentSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    issuedOn: z.string().refine(isRealDate, "not a real calendar date (YYYY-MM-DD)").nullable().optional(),
    precedence: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

policiesRouter.patch("/:kind/documents/:id", (req, res) => {
  const kind = kindOf(req);
  const doc = getDocumentRow(kind, req.params.id);
  if (!doc) throw notFound("document_not_found", "document not found");
  const body = patchDocumentSchema.parse(req.body);
  db.prepare(
    `UPDATE policy_documents
        SET title = COALESCE(?, title),
            issued_on = CASE WHEN ? THEN ? ELSE issued_on END,
            precedence = COALESCE(?, precedence)
      WHERE id = ?`
  ).run(body.title ?? null, body.issuedOn !== undefined ? 1 : 0, body.issuedOn ?? null, body.precedence ?? null, doc.id);
  res.json(documentJson(getDocumentRow(kind, doc.id)!));
});

policiesRouter.delete("/:kind/documents/:id", (req, res) => {
  const kind = kindOf(req);
  const doc = getDocumentRow(kind, req.params.id);
  if (!doc) throw notFound("document_not_found", "document not found");
  db.prepare("DELETE FROM policy_documents WHERE id = ?").run(doc.id);
  deleteFileIfUnreferenced(doc.file_id);
  res.json({ deleted: true, id: doc.id });
});

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

const extractSchema = z.object({
  documentIds: z.array(z.string().min(1)).min(1).max(MAX_POLICY_DOCUMENTS),
});

policiesRouter.post("/:kind/extract", (req, res) => {
  const kind = kindOf(req);
  const { documentIds } = extractSchema.parse(req.body);
  const unique = [...new Set(documentIds)];
  const unknown = unique.filter((id) => !getDocumentRow(kind, id));
  if (unknown.length > 0) {
    throw badRequest("invalid_documents", `not ${kind} documents: ${unknown.join(", ")}`, { documentIds: unknown });
  }
  const running = findRunningJob(kind);
  if (running) throw conflict("extraction_in_progress", "a document reading job is already running", { jobId: running });
  const jobId = createExtractionJob(kind, unique);
  startExtraction(kind, jobId);
  res.status(202).json({ jobId });
});

policiesRouter.get("/:kind/extract/:jobId", (req, res) => {
  const kind = kindOf(req);
  const job = getJobView(kind, req.params.jobId);
  if (!job) throw notFound("job_not_found", "extraction job not found");
  res.json(job);
});

// ---------------------------------------------------------------------------
// GET /:kind: active config, its metadata and the uploaded documents
// ---------------------------------------------------------------------------

policiesRouter.get("/:kind", (req, res) => {
  const kind = kindOf(req);
  const active = getActiveVersion(kind);
  const documents = listDocumentRows(kind).map(documentJson);
  if (!active) {
    res.json({ config: null, versionId: null, version: null, source: null, activatedAt: null, documentIds: [], documents });
    return;
  }
  res.json({
    config: active.config,
    versionId: active.id,
    version: active.version,
    source: active.source,
    activatedAt: active.activatedAt,
    documentIds: active.documentIds,
    summary: summarizeConfig(kind, active.config),
    documents,
  });
});
