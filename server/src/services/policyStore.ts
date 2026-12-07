import { readFileSync } from "node:fs";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { fileUrl } from "../lib/files.js";
import { today } from "../lib/dates.js";
import { formatRM } from "../lib/money.js";
import type { CompanyPolicy, InsurancePolicy } from "../config/policyTypes.js";

export type PolicyKind = "company" | "insurance";
export type PolicyConfig = CompanyPolicy | InsurancePolicy;
export type VersionStatus = "draft" | "active" | "archived";
export type VersionSource = "seed" | "ai" | "manual" | "fallback";

export const POLICY_KINDS: readonly PolicyKind[] = ["company", "insurance"];
export const isPolicyKind = (k: string): k is PolicyKind => k === "company" || k === "insurance";
export const filePurposeFor = (kind: PolicyKind) => (kind === "company" ? "company_doc" : "insurance_doc");

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

interface VersionRow {
  id: number;
  kind: PolicyKind;
  version: number;
  status: VersionStatus;
  config_json: string;
  source: VersionSource;
  document_ids: string;
  ai_model: string | null;
  extraction_job_id: string | null;
  activated_at: string | null;
  created_at: string;
}

export interface PolicyVersion {
  id: number;
  kind: PolicyKind;
  version: number;
  status: VersionStatus;
  source: VersionSource;
  config: PolicyConfig;
  documentIds: string[];
  aiModel: string | null;
  extractionJobId: string | null;
  activatedAt: string | null;
  createdAt: string;
}

function toVersion(row: VersionRow): PolicyVersion {
  return {
    id: row.id,
    kind: row.kind,
    version: row.version,
    status: row.status,
    source: row.source,
    config: JSON.parse(row.config_json) as PolicyConfig,
    documentIds: JSON.parse(row.document_ids) as string[],
    aiModel: row.ai_model,
    extractionJobId: row.extraction_job_id,
    activatedAt: row.activated_at,
    createdAt: row.created_at,
  };
}

export function getActiveVersion(kind: PolicyKind): PolicyVersion | null {
  const row = db
    .prepare("SELECT * FROM policy_versions WHERE user_id = ? AND kind = ? AND status = 'active'")
    .get(currentUserId(), kind) as VersionRow | undefined;
  return row ? toVersion(row) : null;
}

export function getVersion(kind: PolicyKind, id: number): PolicyVersion | null {
  const row = db
    .prepare("SELECT * FROM policy_versions WHERE user_id = ? AND kind = ? AND id = ?")
    .get(currentUserId(), kind, id) as VersionRow | undefined;
  return row ? toVersion(row) : null;
}

export function listVersions(kind: PolicyKind): PolicyVersion[] {
  const rows = db
    .prepare("SELECT * FROM policy_versions WHERE user_id = ? AND kind = ? ORDER BY version DESC")
    .all(currentUserId(), kind) as VersionRow[];
  return rows.map(toVersion);
}

export function insertDraftVersion(
  kind: PolicyKind,
  config: PolicyConfig,
  source: VersionSource,
  opts: { documentIds?: string[]; aiModel?: string | null; extractionJobId?: string | null } = {}
): PolicyVersion {
  const next = (
    db
      .prepare("SELECT COALESCE(MAX(version), 0) + 1 AS v FROM policy_versions WHERE user_id = ? AND kind = ?")
      .get(currentUserId(), kind) as { v: number }
  ).v;
  const info = db
    .prepare(
      `INSERT INTO policy_versions (user_id, kind, version, status, config_json, source, document_ids, ai_model, extraction_job_id)
       VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
    )
    .run(
      currentUserId(),
      kind,
      next,
      JSON.stringify(config),
      source,
      JSON.stringify(opts.documentIds ?? []),
      opts.aiModel ?? null,
      opts.extractionJobId ?? null
    );
  return getVersion(kind, Number(info.lastInsertRowid))!;
}

export function updateDraftConfig(id: number, config: PolicyConfig): void {
  db.prepare("UPDATE policy_versions SET config_json = ? WHERE id = ? AND user_id = ? AND status = 'draft'").run(
    JSON.stringify(config),
    id,
    currentUserId()
  );
}

/**
 * Make `id` the active version in one transaction (the old active one is archived).
 * Returns the number of receipts that still have pending claims checked under the old version.
 */
export function activateVersion(kind: PolicyKind, id: number): { pendingReceiptsAffected: number } {
  let pendingReceiptsAffected = 0;
  db.transaction(() => {
    const old = getActiveVersion(kind);
    if (old && old.id === id) return;
    if (old) {
      pendingReceiptsAffected = (
        db
          .prepare(
            `SELECT COUNT(DISTINCT receipt_id) AS n FROM claims
              WHERE user_id = ? AND status = 'pending' AND policy_version_id = ?`
          )
          .get(currentUserId(), old.id) as { n: number }
      ).n;
      db.prepare("UPDATE policy_versions SET status = 'archived' WHERE id = ?").run(old.id);
    }
    db.prepare("UPDATE policy_versions SET status = 'active', activated_at = datetime('now') WHERE id = ?").run(id);
  })();
  return { pendingReceiptsAffected };
}

/** Short one-line description for the version history, e.g. "13 benefits, dental RM300.00". */
export function summarizeConfig(kind: PolicyKind, config: PolicyConfig): string {
  const benefits = Array.isArray(config.benefits) ? config.benefits : [];
  const enabled = benefits.filter((b) => b && b.enabled !== false).length;
  if (kind === "company") {
    const dental = (benefits as CompanyPolicy["benefits"]).find((b) => b?.id === "dental");
    const dentalText =
      dental && dental.enabled && Number.isSafeInteger(dental.annualLimitSen) && (dental.annualLimitSen ?? -1) >= 0
        ? `, dental ${formatRM(dental.annualLimitSen as number)}`
        : "";
    return `${enabled} benefits${dentalText}`;
  }
  const ins = config as InsurancePolicy;
  return `${ins.planName ?? "Policy"}, ${enabled} benefit items`;
}

// ---------------------------------------------------------------------------
// Defaults and templates
// ---------------------------------------------------------------------------

const DEFAULT_FILES: Record<PolicyKind, string> = {
  company: "acme-company-policy.json",
  insurance: "myhealth-plus-policy.json",
};

export function loadDefaultPolicy(kind: PolicyKind): PolicyConfig {
  return JSON.parse(
    readFileSync(new URL(`../config/defaults/${DEFAULT_FILES[kind]}`, import.meta.url), "utf8")
  ) as PolicyConfig;
}

export interface DemoDocument {
  fileName: string;
  url: string;
  sizeBytes: number;
  sha256: string;
}

let demoDocs: Record<PolicyKind, DemoDocument[]> | null = null;
export function demoDocuments(kind: PolicyKind): DemoDocument[] {
  demoDocs ??= JSON.parse(
    readFileSync(new URL("../config/defaults/demo-documents.json", import.meta.url), "utf8")
  ) as Record<PolicyKind, DemoDocument[]>;
  return demoDocs[kind];
}

/** A blank but valid config for "start from scratch". */
export function templateConfig(kind: PolicyKind): PolicyConfig {
  const year = today().slice(0, 4);
  const provenance = { source: [], confidence: 1 };
  if (kind === "company") {
    const employerName =
      (db.prepare("SELECT employer_name FROM users WHERE id = ?").get(currentUserId()) as
        | { employer_name: string | null }
        | undefined)?.employer_name || "My employer";
    const company: CompanyPolicy = {
      schemaVersion: 1,
      employer: { name: employerName },
      documents: [],
      benefitYear: { basis: "calendar", start: `${year}-01-01`, end: `${year}-12-31`, carryForward: false },
      coordination: "company_first",
      claimRules: {
        ...provenance,
        submissionWindowDays: 30,
        yearEndCutoff: null,
        requiredReceiptFields: [],
        rejectedDocumentTypes: ["quotation", "payment_slip"],
      },
      eligibility: {
        ...provenance,
        rules: [{ employmentType: "permanent_confirmed", eligibleBenefitIds: "all" }],
        proration: "none",
      },
      dependants: { ...provenance, spouseCovered: true, childMaxAge: 18, childMaxAgeStudying: 23, parentsCoveredOnlyBy: [] },
      generalExclusions: [],
      benefits: [],
    };
    return company;
  }
  const owner =
    (db.prepare("SELECT name FROM users WHERE id = ?").get(currentUserId()) as { name: string } | undefined)?.name ||
    "Policy owner";
  const insurance: InsurancePolicy = {
    schemaVersion: 1,
    insurer: "My insurer",
    planName: "My medical plan",
    policyNo: "Not set",
    policyOwner: owner,
    documents: [],
    policyYear: { start: `${year}-01-01`, end: `${year}-12-31`, renewsOn: "01-01" },
    insuredPersons: [],
    overallAnnualLimitSen: null,
    lifetimeLimitSen: null,
    deductibleSen: 0,
    coInsurance: null,
    limitGroups: [],
    waitingPeriods: [],
    benefits: [],
    exclusions: [],
    claimRules: {
      ...provenance,
      submissionWindowDays: 30,
      windowStartsFrom: "treatment_or_discharge",
      channels: [],
      requiredDocuments: [],
    },
    ridersNotPurchased: [],
  };
  return insurance;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export interface PolicyDocumentRow {
  id: string;
  kind: PolicyKind;
  file_id: string;
  title: string;
  issued_on: string | null;
  precedence: number;
  uploaded_at: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  sha256: string;
}

const DOC_SELECT = `SELECT d.id, d.kind, d.file_id, d.title, d.issued_on, d.precedence, d.uploaded_at,
                           f.original_name, f.mime, f.size_bytes, f.sha256
                      FROM policy_documents d JOIN files f ON f.id = d.file_id`;

export function listDocumentRows(kind: PolicyKind): PolicyDocumentRow[] {
  return db
    .prepare(`${DOC_SELECT} WHERE d.user_id = ? AND d.kind = ? ORDER BY d.precedence, d.uploaded_at`)
    .all(currentUserId(), kind) as PolicyDocumentRow[];
}

export function getDocumentRow(kind: PolicyKind, id: string): PolicyDocumentRow | null {
  return (
    (db.prepare(`${DOC_SELECT} WHERE d.user_id = ? AND d.kind = ? AND d.id = ?`).get(currentUserId(), kind, id) as
      | PolicyDocumentRow
      | undefined) ?? null
  );
}

export function findDocumentBySha(kind: PolicyKind, sha256: string): PolicyDocumentRow | null {
  return (
    (db
      .prepare(`${DOC_SELECT} WHERE d.user_id = ? AND d.kind = ? AND f.sha256 = ? LIMIT 1`)
      .get(currentUserId(), kind, sha256) as PolicyDocumentRow | undefined) ?? null
  );
}

/** Public JSON for a policy document: no storage names or paths. */
export function documentJson(row: PolicyDocumentRow) {
  return {
    id: row.id,
    kind: row.kind,
    fileId: row.file_id,
    fileName: row.original_name,
    title: row.title,
    issuedOn: row.issued_on,
    precedence: row.precedence,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    uploadedAt: row.uploaded_at,
    fileUrl: fileUrl(row.file_id),
  };
}
