import { getAt, resolvePath } from "./paths";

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
