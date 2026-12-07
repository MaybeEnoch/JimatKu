/**
 * Turns the AI's (or the offline fallback's) policy JSON into a config the editor can show:
 * money coerced to sen, stable ids, only known expense types, citations that point at real
 * uploaded documents, conflicts/missing passed through, and validation errors as warnings.
 * Nothing here guesses a value: anything it cannot fix is left for the user to fill in.
 */
import { z } from "zod";
import { EXPENSE_TYPES } from "../config/policyTypes.js";
import { isOptionalPolicyField, validatePolicy } from "../config/policySchemas.js";
import { labelForPath } from "../config/policyCatalog.js";
import { formatRM, rmToSen } from "../lib/money.js";
import type { PolicyConfig, PolicyKind } from "../services/policyStore.js";

export interface UploadedDoc {
  id: string;
  fileName: string;
  title: string;
  issuedOn: string | null;
  precedence: number;
  sha256: string;
}

export interface PolicyConflict {
  path: string;
  values: { value: unknown; documentId: string; quote: string }[];
  chosen: unknown;
  reason: string;
}
export interface MissingField {
  path: string;
  message: string;
}
export interface PolicyWarning {
  path: string | null;
  message: string;
}
export interface DiffEntry {
  path: string;
  label: string;
  before: string | null;
  after: string | null;
}
export interface NormalizedPolicy {
  config: PolicyConfig;
  valid: boolean;
  conflicts: PolicyConflict[];
  missing: MissingField[];
  warnings: PolicyWarning[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const KNOWN_TYPES = new Set<string>(EXPENSE_TYPES);
const MAX_QUOTE = 300;

/** Relaxed check used inside chatJson: any object with a benefits array is accepted here. */
export const relaxedPolicySchema = z
  .object({
    benefits: z.array(z.unknown()),
    conflicts: z.array(z.unknown()).optional(),
    missing: z.array(z.unknown()).optional(),
  })
  .passthrough();

export function parseRelaxedPolicy(raw: unknown): Obj {
  return relaxedPolicySchema.parse(raw) as Obj;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

// ---------------------------------------------------------------------------
// normalizePolicy
// ---------------------------------------------------------------------------

export function normalizePolicy(kind: PolicyKind, raw: unknown, docs: UploadedDoc[]): NormalizedPolicy {
  const warnings: PolicyWarning[] = [];
  const input: Obj = isObj(raw) ? structuredClone(raw) : {};
  const rawConflicts = Array.isArray(input.conflicts) ? input.conflicts : [];
  const rawMissing = Array.isArray(input.missing) ? input.missing : [];
  delete input.conflicts;
  delete input.missing;

  const cfg = input;
  cfg.schemaVersion = 1;
  coerceNumbers(cfg, "", warnings);

  // Structural defaults only: empty lists and provenance. Never a money value or a rule.
  const listKeys =
    kind === "company"
      ? ["generalExclusions", "benefits"]
      : ["insuredPersons", "limitGroups", "waitingPeriods", "benefits", "exclusions", "ridersNotPurchased"];
  for (const k of listKeys) if (!Array.isArray(cfg[k])) cfg[k] = [];
  const groupKeys = kind === "company" ? ["claimRules", "eligibility", "dependants"] : ["claimRules"];
  for (const k of groupKeys) {
    if (!isObj(cfg[k])) cfg[k] = {};
    fillProvenance(cfg[k] as Obj);
  }

  const benefits = (cfg.benefits as unknown[]).filter(isObj);
  cfg.benefits = benefits;
  const benefitIdMap = assignIds(benefits, (b) => String(b.name ?? ""), "benefit");
  for (const b of benefits) {
    fillProvenance(b);
    const label = String(b.id);
    if (kind === "company") {
      for (const k of ["coveredRelationships", "coveredExpenseTypes", "excludedExpenseTypes", "conditions"]) {
        if (!Array.isArray(b[k])) b[k] = [];
      }
      b.coveredExpenseTypes = keepKnownTypes(b.coveredExpenseTypes as unknown[], `benefit ${label}`, warnings);
      b.excludedExpenseTypes = keepKnownTypes(b.excludedExpenseTypes as unknown[], `benefit ${label}`, warnings);
      if (Array.isArray(b.frequency)) {
        b.frequency = b.frequency.filter(isObj).map((f) => ({
          ...f,
          expenseTypes: keepKnownTypes(Array.isArray(f.expenseTypes) ? f.expenseTypes : [], `benefit ${label}`, warnings),
        }));
      }
    } else {
      if (!Array.isArray(b.expenseTypes)) b.expenseTypes = [];
      b.expenseTypes = keepKnownTypes(b.expenseTypes as unknown[], `benefit ${label}`, warnings);
    }
  }

  const exclusionsKey = kind === "company" ? "generalExclusions" : "exclusions";
  const exclusions = (cfg[exclusionsKey] as unknown[]).filter(isObj);
  cfg[exclusionsKey] = exclusions;
  assignIds(exclusions, (e) => String(e.text ?? ""), "exclusion");
  for (const e of exclusions) {
    if (Array.isArray(e.expenseTypes)) {
      e.expenseTypes = keepKnownTypes(e.expenseTypes, `exclusion ${String(e.id)}`, warnings);
    }
  }

  if (kind === "company") {
    remapBenefitRefs(cfg, benefitIdMap);
  } else {
    const groups = (cfg.limitGroups as unknown[]).filter(isObj);
    cfg.limitGroups = groups;
    const groupIdMap = assignIds(groups, (g) => String(g.name ?? ""), "group");
    for (const b of benefits) {
      if (typeof b.limitGroupId === "string" && groupIdMap.has(b.limitGroupId)) {
        b.limitGroupId = groupIdMap.get(b.limitGroupId);
      }
    }
  }

  // Documents come from the real uploads, never from the AI.
  cfg.documents = docs.map((d) => ({
    id: d.id,
    fileName: d.fileName,
    title: d.title,
    ...(d.issuedOn ? { issuedOn: d.issuedOn } : {}),
    precedence: d.precedence,
  }));

  const resolveDoc = docResolver(docs);
  fixCitations(cfg, resolveDoc);

  const conflicts = normalizeConflicts(rawConflicts, resolveDoc);
  const missing = normalizeMissing(rawMissing).filter((field) => !isOptionalPolicyField(kind, field.path));
  if (kind === "company" && isObj(cfg.claimRules) && cfg.claimRules.yearEndCutoff == null) {
    if (!missing.some((m) => m.path === "claimRules.yearEndCutoff")) {
      missing.push({ path: "claimRules.yearEndCutoff", message: "No year-end cut-off date found in your documents." });
    }
  }

  const result = validatePolicy(kind, cfg);
  if (result.ok) {
    return { config: result.config as PolicyConfig, valid: true, conflicts, missing, warnings };
  }
  for (const e of result.errors) warnings.push({ path: e.path, message: e.message });
  return { config: cfg as unknown as PolicyConfig, valid: false, conflicts, missing, warnings };
}

/** Money given as "RM1,500" or 300.5 becomes integer sen; percent strings become numbers. */
function coerceNumbers(node: unknown, path: string, warnings: PolicyWarning[]): void {
  if (Array.isArray(node)) {
    node.forEach((v, i) => coerceNumbers(v, path ? `${path}.${i}` : String(i), warnings));
    return;
  }
  if (!isObj(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const here = path ? `${path}.${key}` : key;
    if (key.endsWith("Sen") && (typeof value === "string" || (typeof value === "number" && !Number.isInteger(value)))) {
      const text = String(value).trim();
      try {
        if (/rm|\./i.test(text)) node[key] = rmToSen(text);
        else if (/^\d+$/.test(text)) node[key] = Number(text);
        else throw new Error("not money");
      } catch {
        warnings.push({ path: here, message: `Could not read the amount '${text}'; please enter it.` });
      }
    } else if (/percent$/i.test(key) && typeof value === "string") {
      const n = Number(value.replace("%", "").trim());
      if (Number.isFinite(n)) node[key] = n;
    } else if (key === "confidence" && typeof value === "string") {
      const n = Number(value);
      if (Number.isFinite(n)) node[key] = n;
    } else {
      coerceNumbers(value, here, warnings);
    }
  }
}

function fillProvenance(group: Obj): void {
  if (!Array.isArray(group.source)) group.source = [];
  const c = typeof group.confidence === "number" ? group.confidence : 0.5;
  group.confidence = Math.min(1, Math.max(0, c));
}

/** Give every item a slug id (from its id, else its name), unique within the list. Returns old -> new. */
function assignIds(items: Obj[], nameOf: (o: Obj) => string, fallback: string): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  items.forEach((item, i) => {
    const original = typeof item.id === "string" ? item.id : "";
    const base = slugify(original || nameOf(item)) || `${fallback}_${i + 1}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    if (original && original !== id && !map.has(original)) map.set(original, id);
    item.id = id;
  });
  return map;
}

function keepKnownTypes(list: unknown[], where: string, warnings: PolicyWarning[]): string[] {
  const out: string[] = [];
  for (const t of list) {
    if (typeof t === "string" && KNOWN_TYPES.has(t)) {
      if (!out.includes(t)) out.push(t);
    } else {
      warnings.push({ path: null, message: `Unknown expense type '${String(t)}' on ${where} was removed` });
    }
  }
  return out;
}

function remapBenefitRefs(cfg: Obj, map: Map<string, string>): void {
  if (map.size === 0) return;
  const fix = (id: unknown) => (typeof id === "string" && map.has(id) ? map.get(id) : id);
  if (isObj(cfg.eligibility) && Array.isArray(cfg.eligibility.rules)) {
    for (const r of cfg.eligibility.rules.filter(isObj)) {
      if (Array.isArray(r.eligibleBenefitIds)) r.eligibleBenefitIds = r.eligibleBenefitIds.map(fix);
    }
  }
  if (isObj(cfg.dependants) && Array.isArray(cfg.dependants.parentsCoveredOnlyBy)) {
    cfg.dependants.parentsCoveredOnlyBy = cfg.dependants.parentsCoveredOnlyBy.map(fix);
  }
}

/** Match a cited document by id, or by its exact file name. Anything else is unknown. */
function docResolver(docs: UploadedDoc[]): (ref: unknown, fileName?: unknown) => UploadedDoc | null {
  return (ref, fileName) =>
    docs.find((d) => d.id === ref) ??
    docs.find((d) => typeof fileName === "string" && d.fileName === fileName) ??
    docs.find((d) => typeof ref === "string" && d.fileName === ref) ??
    null;
}

/** Keep only citations of uploaded documents; a group that lost one is capped at 0.5 confidence. */
function fixCitations(node: unknown, resolve: ReturnType<typeof docResolver>): void {
  if (Array.isArray(node)) {
    node.forEach((v) => fixCitations(v, resolve));
    return;
  }
  if (!isObj(node)) return;
  if (Array.isArray(node.source)) {
    let dropped = false;
    const kept: Obj[] = [];
    for (const c of node.source) {
      const doc = isObj(c) ? resolve(c.documentId, c.fileName) : null;
      const quote = isObj(c) && typeof c.quote === "string" ? c.quote.trim().slice(0, MAX_QUOTE) : "";
      if (!doc || !quote) {
        dropped = true;
        continue;
      }
      const page = isObj(c) && Number.isInteger(c.page) && (c.page as number) > 0 ? (c.page as number) : undefined;
      kept.push({ documentId: doc.id, fileName: doc.fileName, ...(page ? { page } : {}), quote });
    }
    node.source = kept;
    if (dropped) {
      const c = typeof node.confidence === "number" ? node.confidence : 0.5;
      node.confidence = Math.min(c, 0.5);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key !== "source") fixCitations(value, resolve);
  }
}

function normalizeConflicts(raw: unknown[], resolve: ReturnType<typeof docResolver>): PolicyConflict[] {
  const out: PolicyConflict[] = [];
  for (const c of raw) {
    if (!isObj(c) || typeof c.path !== "string" || !Array.isArray(c.values)) continue;
    const values: PolicyConflict["values"] = [];
    for (const v of c.values) {
      if (!isObj(v)) continue;
      const doc = resolve(v.documentId, v.fileName);
      if (!doc) continue;
      values.push({
        value: v.value,
        documentId: doc.id,
        quote: typeof v.quote === "string" ? v.quote.trim().slice(0, MAX_QUOTE) : "",
      });
    }
    if (values.length < 2) continue;
    out.push({ path: c.path, values, chosen: c.chosen, reason: typeof c.reason === "string" ? c.reason : "" });
  }
  return out;
}

function normalizeMissing(raw: unknown[]): MissingField[] {
  const out: MissingField[] = [];
  for (const m of raw) {
    let entry: MissingField | null = null;
    if (typeof m === "string" && m.trim()) {
      entry = { path: m.trim(), message: "Not found in your documents, please fill in." };
    } else if (isObj(m) && typeof m.path === "string") {
      const msg = typeof m.message === "string" ? m.message : typeof m.reason === "string" ? m.reason : "";
      entry = { path: m.path, message: msg || "Not found in your documents, please fill in." };
    }
    if (entry && !out.some((e) => e.path === entry!.path)) out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Diff and user-edit marking
// ---------------------------------------------------------------------------

const PROVENANCE_KEYS = new Set(["source", "confidence", "userEdited"]);

interface Leaf {
  value: unknown;
  key: string;
  itemName: string | null;
}

/** Key for an element of a list of objects, so items are compared by identity rather than position. */
function itemKey(o: Obj, index: number): string {
  for (const k of ["id", "employmentType", "kind", "name"]) {
    if (typeof o[k] === "string" && o[k]) return o[k] as string;
  }
  return String(index);
}

function itemName(o: Obj): string | null {
  for (const k of ["name", "text", "employmentType", "kind", "id"]) {
    if (typeof o[k] === "string" && o[k]) return o[k] as string;
  }
  return null;
}

function flatten(
  node: unknown,
  path: string,
  key: string,
  ctxName: string | null,
  leaves: Map<string, Leaf>,
  items: Map<string, string>
): void {
  if (Array.isArray(node) && node.length > 0 && node.every(isObj)) {
    node.forEach((o, i) => {
      const p = `${path}.${itemKey(o as Obj, i)}`;
      const name = itemName(o as Obj) ?? String(i + 1);
      items.set(p, name);
      flatten(o, p, key, name, leaves, items);
    });
    return;
  }
  if (isObj(node)) {
    for (const [k, v] of Object.entries(node)) {
      if (PROVENANCE_KEYS.has(k)) continue;
      if (!path && k === "documents") continue;
      flatten(v, path ? `${path}.${k}` : k, k, ctxName, leaves, items);
    }
    return;
  }
  leaves.set(path, { value: node, key, itemName: ctxName });
}

function display(key: string, value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return "Not set";
  if (typeof value === "number" && key.endsWith("Sen") && Number.isSafeInteger(value) && value >= 0) {
    return formatRM(value);
  }
  if (typeof value === "number" && /percent$/i.test(key)) return `${value}%`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(", ") : "None";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/** Path-by-path changes from `before` to `after`, ignoring documents, citations and confidence. */
export function diffPolicies(kind: PolicyKind, before: unknown, after: unknown): DiffEntry[] {
  const bLeaves = new Map<string, Leaf>();
  const aLeaves = new Map<string, Leaf>();
  const bItems = new Map<string, string>();
  const aItems = new Map<string, string>();
  flatten(before ?? {}, "", "", null, bLeaves, bItems);
  flatten(after ?? {}, "", "", null, aLeaves, aItems);

  const out: DiffEntry[] = [];
  const addedOrRemoved = new Set<string>();
  for (const [p, name] of bItems) {
    if (!aItems.has(p)) {
      addedOrRemoved.add(p);
      out.push({ path: p, label: `Removed: ${name}`, before: name, after: null });
    }
  }
  for (const [p, name] of aItems) {
    if (!bItems.has(p)) {
      addedOrRemoved.add(p);
      out.push({ path: p, label: `Added: ${name}`, before: null, after: name });
    }
  }
  const underChangedItem = (p: string) => [...addedOrRemoved].some((ip) => p.startsWith(`${ip}.`));

  const paths = new Set([...bLeaves.keys(), ...aLeaves.keys()]);
  for (const p of paths) {
    if (underChangedItem(p)) continue;
    const b = bLeaves.get(p);
    const a = aLeaves.get(p);
    if (JSON.stringify(b?.value) === JSON.stringify(a?.value)) continue;
    const leaf = (a ?? b)!;
    const label = labelForPath(kind, p);
    out.push({
      path: p,
      label: leaf.itemName ? `${leaf.itemName}: ${label}` : label,
      before: display(leaf.key, b?.value),
      after: display(leaf.key, a?.value),
    });
  }
  return out;
}

const stripProvenance = (o: unknown) =>
  JSON.stringify(o, (k, v) => (PROVENANCE_KEYS.has(k) ? undefined : v));

/**
 * Mark every field group the user changed (compared with `previous`) as userEdited with
 * confidence 1: benefits, exclusions and the claim/eligibility/dependant groups.
 */
export function markUserEdits(kind: PolicyKind, previous: PolicyConfig | null, next: PolicyConfig): PolicyConfig {
  const out = structuredClone(next) as unknown as Obj;
  const prev = (previous ?? {}) as unknown as Obj;
  const mark = (g: Obj) => {
    g.userEdited = true;
    g.confidence = 1;
  };

  const listKeys = kind === "company" ? ["benefits", "generalExclusions"] : ["benefits", "exclusions"];
  for (const key of listKeys) {
    const before = new Map(
      (Array.isArray(prev[key]) ? (prev[key] as unknown[]) : []).filter(isObj).map((o) => [String(o.id), o])
    );
    for (const item of (Array.isArray(out[key]) ? (out[key] as unknown[]) : []).filter(isObj)) {
      const old = before.get(String(item.id));
      if (!old || stripProvenance(old) !== stripProvenance(item)) mark(item);
    }
  }
  const groupKeys = kind === "company" ? ["claimRules", "eligibility", "dependants"] : ["claimRules"];
  for (const key of groupKeys) {
    if (isObj(out[key]) && stripProvenance(prev[key]) !== stripProvenance(out[key])) mark(out[key] as Obj);
  }
  return out as unknown as PolicyConfig;
}
