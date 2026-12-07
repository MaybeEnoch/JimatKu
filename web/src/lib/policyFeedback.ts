import { getAt, resolvePath } from "./paths";
import type { DiffEntry, ExtractionJob, PolicyConfig } from "../api/client";

type PolicyReview = NonNullable<ExtractionJob["result"]>;

/** Keep AI feedback attached to the same benefit when the editor reorders its lists. */
export function stabilizePolicyReview(result: PolicyReview): PolicyReview {
  const stablePath = (path: string) => {
    const parts = resolvePath(result.config, path);
    if (!parts) return path;
    return parts.map((part, i) => {
      const item = typeof part === "number" ? getAt(result.config, parts.slice(0, i + 1)) as { id?: string } | undefined : undefined;
      return item?.id ?? part;
    }).join(".");
  };
  return {
    ...result,
    conflicts: result.conflicts.map(entry => ({ ...entry, path: stablePath(entry.path) })),
    missing: result.missing.map(entry => ({ ...entry, path: stablePath(entry.path) })),
    warnings: result.warnings.map(entry => ({ ...entry, path: entry.path ? stablePath(entry.path) : null })),
  };
}

/** A successful save has passed server validation; retain only unresolved missing values and notices. */
export function refreshPolicyReview(result: PolicyReview, config: PolicyConfig, diff: DiffEntry[]): PolicyReview {
  const empty = (value: unknown): boolean => value == null || (typeof value === "string" && !value.trim())
    || (Array.isArray(value) && value.length === 0)
    || (typeof value === "object" && Object.keys(value).length === 0);
  return {
    ...result,
    config,
    diff,
    missing: result.missing.filter(entry => {
      const path = resolvePath(config, entry.path);
      return path !== null && empty(getAt(config, path));
    }),
    conflicts: result.conflicts.filter(entry => resolvePath(config, entry.path) !== null),
    warnings: result.warnings.filter(entry => entry.path === null),
  };
}

/** Resolve catalogue labels and include the benefit/person name for repeated fields. */
export function policyFieldLabel(entries: { path: string; label: string }[], config: unknown, path: string): string {
  const parts = resolvePath(config, path) ?? path.split(".");
  const pattern = parts.reduce<string>((out, part) => typeof part === "number" ? `${out}[]` : `${out ? out + "." : ""}${part}`, "");
  const humanize = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ").replace(/^./, c => c.toUpperCase());
  const label = entries.find(e => e.path === pattern)?.label ?? humanize(String(parts.at(-1) ?? "Policy details"));
  const index = parts.findIndex(p => typeof p === "number");
  if (index < 0) return label;
  const item = getAt(config, parts.slice(0, index + 1)) as { name?: unknown; text?: unknown } | undefined;
  const name = item?.name ?? item?.text;
  const context = typeof name === "string" && name.trim() ? name : `${humanize(String(parts[index - 1]))} ${Number(parts[index]) + 1}`;
  return `${context}: ${label}`;
}

/** Previously saved extraction jobs can still contain the old validator messages. */
export function policyFeedbackMessage(message: string): string {
  if (message === "Required") return "Enter this information from your document.";
  if (/^Expected boolean, received /.test(message)) return "Choose Yes or No.";
  if (/^Expected number, received /.test(message)) return "Enter a valid number.";
  if (/^Expected string, received /.test(message)) return "Enter this information from your document.";
  if (/^Expected object, received /.test(message)) return "Add the missing details for this section.";
  if (/^Expected array, received /.test(message)) return "Check the items in this list.";
  if (/^(Invalid enum value|Invalid literal value)/.test(message)) return "Choose one of the available options.";
  return message;
}

/** Native disclosures keep fields mounted so missing-field links can reveal them. */
export function revealPolicyField(root: ParentNode, config: unknown, path: string): boolean {
  const parts = resolvePath(config, path);
  if (!parts) return false;
  const resolved = parts.join(".");
  const fields = Array.from(root.querySelectorAll<HTMLElement>("[data-policy-field]"));
  const field = fields.find(e => e.dataset.policyField === resolved)
    ?? fields.find(e => e.dataset.policyField?.startsWith(`${resolved}.`))
    ?? fields.filter(e => resolved.startsWith(`${e.dataset.policyField}.`)).sort((a, b) => (b.dataset.policyField?.length ?? 0) - (a.dataset.policyField?.length ?? 0))[0];
  const section = field?.closest<HTMLDetailsElement>("details") ?? Array.from(root.querySelectorAll<HTMLDetailsElement>("details[data-policy-paths]")).find(e => {
    const paths = JSON.parse(e.dataset.policyPaths ?? "[]") as string[];
    return paths.some(p => resolved === p || resolved.startsWith(`${p}.`) || p.startsWith(`${resolved}.`));
  });
  if (!field && !section) return false;
  for (let details = section; details; details = details.parentElement?.closest<HTMLDetailsElement>("details") ?? undefined) details.open = true;
  const target = field?.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])") ?? field ?? section!.querySelector<HTMLElement>("summary")!;
  target.focus({ preventScroll: true });
  (field ?? section!).scrollIntoView({ behavior: "smooth", block: "center" });
  return true;
}
