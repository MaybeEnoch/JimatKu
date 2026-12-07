/**
 * Manual editor for a company handbook or insurance config, rendered from the server's
 * parameter catalog (GET /api/policies/:kind/catalog) instead of hardcoded fields.
 */
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import type { Catalog, CatalogEntry, PolicyConfig, PolicyDocument, PolicyKind } from "../api/client";
import type { SourceCitation } from "../api/policyTypes";
import { getAt, pathId, setAt } from "../lib/paths";
import { ChevronDownIcon, CopyIcon, ExternalIcon, PlusIcon, SearchIcon, TrashIcon } from "./Icons";
import { Button, ConfidenceBadge, Modal, MoneyInput, Toggle } from "./ui";
import DateInput from "./DateInput";

type Obj = Record<string, unknown>;

interface Props {
  kind: PolicyKind;
  catalog: Catalog;
  config: PolicyConfig;
  onChange: (config: PolicyConfig) => void;
  documents: PolicyDocument[];
  errors: Map<string, string>;
  familyMembers: { name: string; relationship: string; dob: string }[];
}

let idSeq = 0;
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(idSeq++).toString(36)}`;

/** A valid-looking blank item for each repeatable list. */
function blankItem(kind: PolicyKind, list: string): Obj {
  switch (list) {
    case "benefits":
      return kind === "company"
        ? {
            id: newId("benefit"),
            name: "New benefit",
            category: "other",
            enabled: true,
            coveredRelationships: ["self"],
            limitScope: "employee",
            annualLimitSen: null,
            coveredExpenseTypes: [],
            excludedExpenseTypes: [],
            conditions: [],
            source: [],
            confidence: 1,
          }
        : { id: newId("item"), name: "New benefit item", group: "outpatient_rider", enabled: true, expenseTypes: [], limitType: "as_charged", limitSen: null, coInsuranceApplies: false, source: [], confidence: 1 };
    case "generalExclusions":
    case "exclusions":
      return { id: newId("excl"), text: "New exclusion", expenseTypes: [] };
    case "eligibility.rules":
      return { employmentType: "permanent_confirmed", eligibleBenefitIds: [] };
    case "insuredPersons":
      return { name: "", relationship: "child", dob: "", coverStart: "" };
    case "limitGroups":
      return { id: newId("group"), name: "New shared limit", annualLimitSen: 0 };
    case "waitingPeriods":
      return { kind: "illness", days: 30, conditions: [] };
    default:
      return {};
  }
}

export default function PolicyEditor({ kind, catalog, config, onChange, documents, errors, familyMembers }: Props) {
  const cfg = config as unknown as Obj;
  const set = (path: (string | number)[], value: unknown) => {
    let next = setAt(cfg, path, value);
    if (path.at(-2) === "copay") {
      const parent = path.slice(0, -1);
      const copay = getAt(next, parent) as Obj;
      // Removing both percentages removes the optional rule, rather than leaving an invalid object.
      if (copay.panelPercent == null && copay.nonPanelPercent == null) next = setAt(next, parent, null);
    }
    onChange(next as unknown as PolicyConfig);
  };

  // Entries grouped: plain fields per group, and repeatable lists (by list path).
  const groups = useMemo(
    () =>
      catalog.groups.map((g) => {
        const own = catalog.entries.filter((e) => e.group === g.id);
        const plain = own.filter((e) => !e.path.includes("[]"));
        const listPath = g.repeatable;
        const itemEntries = listPath ? catalog.entries.filter((e) => e.path.startsWith(`${listPath}[].`)) : [];
        return { ...g, plain, itemEntries };
      }),
    [catalog]
  );

  const dynamicOptions = (e: CatalogEntry): { value: string; label: string }[] | undefined => {
    if (e.options && e.options.length > 0) return e.options;
    if (e.path.endsWith("limitGroupId")) return ((cfg.limitGroups as Obj[]) ?? []).map((g) => ({ value: String(g.id), label: String(g.name) }));
    if (e.path.endsWith("eligibleBenefitIds") || e.path.endsWith("parentsCoveredOnlyBy"))
      return ((cfg.benefits as Obj[]) ?? []).map((b) => ({ value: String(b.id), label: String(b.name) }));
    return e.options;
  };

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <Group key={g.id} paths={[...g.plain.map(e => e.path), ...(g.repeatable ? [g.repeatable] : [])]} title={g.label} count={g.repeatable ? ((getAt(cfg, g.repeatable.split(".")) as unknown[]) ?? []).length : undefined} defaultOpen={g.repeatable === "benefits"}>
          {g.plain.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {g.plain.map((e) => {
                const path = e.path.split(".");
                return <FieldControl key={e.path} entry={e} path={path} value={getAt(cfg, path)} onChange={(v) => set(path, v)} catalog={catalog} options={dynamicOptions(e)} error={errors.get(path.join("."))} documents={documents} />;
              })}
            </div>
          )}
          {g.repeatable && (
            <RepeatableList
              kind={kind}
              listPath={g.repeatable}
              entries={g.itemEntries}
              cfg={cfg}
              set={set}
              catalog={catalog}
              dynamicOptions={dynamicOptions}
              errors={errors}
              documents={documents}
              familyMembers={g.repeatable === "insuredPersons" ? familyMembers : undefined}
            />
          )}
        </Group>
      ))}
    </div>
  );
}

function Group({ title, paths, count, defaultOpen, children }: { title: string; paths: string[]; count?: number; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="card group" open={defaultOpen} data-policy-paths={JSON.stringify(paths)}>
      <summary className="flex w-full cursor-pointer list-none items-center justify-between px-4 py-3 text-left [&::-webkit-details-marker]:hidden">
        <span className="font-bold">
          {title} {count != null && <span className="text-sm font-normal text-ink-faint">({count})</span>}
        </span>
        <ChevronDownIcon className="h-5 w-5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-stone-100 p-4">{children}</div>
    </details>
  );
}

function RepeatableList({
  kind,
  listPath,
  entries,
  cfg,
  set,
  catalog,
  dynamicOptions,
  errors,
  documents,
  familyMembers,
}: {
  kind: PolicyKind;
  listPath: string;
  entries: CatalogEntry[];
  cfg: Obj;
  set: (path: (string | number)[], value: unknown) => void;
  catalog: Catalog;
  dynamicOptions: (e: CatalogEntry) => { value: string; label: string }[] | undefined;
  errors: Map<string, string>;
  documents: PolicyDocument[];
  familyMembers?: { name: string; relationship: string; dob: string }[];
}) {
  const base = listPath.split(".");
  const list = ((getAt(cfg, base) as Obj[]) ?? []) as Obj[];
  const setList = (next: Obj[]) => set(base, next);
  const header = entries.filter((e) => /\[\]\.(name|text|employmentType|kind)$/.test(e.path));
  const rest = entries.filter((e) => !header.includes(e) && !/\[\]\.(enabled|confidence)$/.test(e.path));
  const hasEnabled = entries.some((e) => e.path.endsWith("[].enabled"));
  const remove = (index: number) => {
    const id = list[index].id;
    let next = setAt(cfg, base, list.filter((_, i) => i !== index));
    if (kind === "company" && listPath === "benefits") {
      const rules = (getAt(cfg, ["eligibility", "rules"]) as Obj[] | undefined) ?? [];
      next = setAt(next, ["eligibility", "rules"], rules.map(rule => ({
        ...rule,
        eligibleBenefitIds: Array.isArray(rule.eligibleBenefitIds) ? rule.eligibleBenefitIds.filter(value => value !== id) : rule.eligibleBenefitIds,
      })));
      const parents = (getAt(cfg, ["dependants", "parentsCoveredOnlyBy"]) as string[] | undefined) ?? [];
      next = setAt(next, ["dependants", "parentsCoveredOnlyBy"], parents.filter(value => value !== id));
    }
    if (kind === "insurance" && listPath === "limitGroups") {
      next = setAt(next, ["benefits"], ((cfg.benefits as Obj[]) ?? []).map(benefit => benefit.limitGroupId === id ? { ...benefit, limitGroupId: null } : benefit));
    }
    set([], next);
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3">
        <AnimatePresence initial={false}>
          {list.map((item, i) => {
            const itemPath = [...base, i];
            const anyError = [...errors.keys()].some((k) => k.startsWith(itemPath.join(".") + "."));
            return (
              <motion.div key={String(item.id ?? i)} layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className={`rounded-2xl border p-4 ${anyError ? "border-rose-300" : "border-stone-200"} ${item.enabled === false ? "bg-stone-50" : "bg-white"}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {hasEnabled && <div data-policy-field={[...itemPath, "enabled"].join(".")} tabIndex={-1}><Toggle checked={item.enabled !== false} onChange={(v) => set([...itemPath, "enabled"], v)} label="Enabled" /></div>}
                  <div className="min-w-0 flex-1">
                    {header.map((e) => {
                      const p = [...itemPath, ...e.path.slice(listPath.length + 3).split(".")];
                      return <FieldControl key={e.path} entry={e} path={p} value={getAt(cfg, p)} onChange={(v) => set(p, v)} catalog={catalog} options={dynamicOptions(e)} error={errors.get(p.join("."))} documents={documents} compact />;
                    })}
                  </div>
                  {typeof item.confidence === "number" && <ConfidenceBadge value={item.confidence} />}
                  <div className="flex">
                    <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:bg-stone-100" title="Move up" disabled={i === 0} onClick={() => setList(swap(list, i, i - 1))} aria-label="Move up">
                      ↑
                    </button>
                    <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:bg-stone-100" title="Move down" disabled={i === list.length - 1} onClick={() => setList(swap(list, i, i + 1))} aria-label="Move down">
                      ↓
                    </button>
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-ink-faint hover:bg-stone-100"
                      title="Duplicate"
                      onClick={() => setList([...list.slice(0, i + 1), { ...structuredClone(item), ...(item.id ? { id: newId(String(item.id)) } : {}), name: item.name ? `${String(item.name)} (copy)` : item.name }, ...list.slice(i + 1)])}
                      aria-label="Duplicate"
                    >
                      <CopyIcon className="h-4 w-4" />
                    </button>
                    <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:bg-rose-50 hover:text-rose-600" title="Delete" onClick={() => remove(i)} aria-label={`Delete ${String(item.name ?? item.text ?? "item")}`}>
                      <TrashIcon />
                    </button>
                  </div>
                </div>
                {familyMembers && (
                  <select
                    className="input-base mb-3"
                    aria-label="Pick from family"
                    value=""
                    onChange={(e) => {
                      const m = familyMembers[Number(e.target.value)];
                      if (m) setList(list.map((x, j) => (j === i ? { ...x, name: m.name, relationship: m.relationship, dob: m.dob } : x)));
                    }}
                  >
                    <option value="">Pick from family…</option>
                    {familyMembers.map((m, k) => (
                      <option key={k} value={k}>
                        {m.name} ({m.relationship})
                      </option>
                    ))}
                  </select>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  {rest.map((e) => {
                    const p = [...itemPath, ...e.path.slice(listPath.length + 3).split(".")];
                    return <FieldControl key={e.path} entry={e} path={p} value={getAt(cfg, p)} onChange={(v) => set(p, v)} catalog={catalog} options={dynamicOptions(e)} error={errors.get(p.join("."))} documents={documents} />;
                  })}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <Button size="sm" variant="secondary" onClick={() => setList([...list, blankItem(kind, listPath)])}>
        <PlusIcon className="h-4 w-4" /> Add
      </Button>
    </div>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  if (b < 0 || b >= list.length) return list;
  const copy = [...list];
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}

const WIDE = new Set<string>(["expenseTypes", "list-text", "multiselect", "relationships"]);

function FieldControl({
  entry,
  path,
  value,
  onChange,
  catalog,
  options,
  error,
  documents,
  compact,
}: {
  entry: CatalogEntry;
  path: (string | number)[];
  value: unknown;
  onChange: (v: unknown) => void;
  catalog: Catalog;
  options?: { value: string; label: string }[];
  error?: string;
  documents: PolicyDocument[];
  compact?: boolean;
}) {
  const id = pathId(path);
  const key = String(path[path.length - 1]);
  const invalid = !!error;
  const cls = `input-base ${invalid ? "border-rose-400 ring-2 ring-rose-100" : ""}`;
  let control: React.ReactNode;

  if (key === "source") {
    control = <Citations value={value as SourceCitation[] | undefined} documents={documents} />;
  } else if (key === "confidence") {
    return null;
  } else if (key === "frequency") {
    control = <FrequencyRows value={(value as Obj[] | undefined) ?? []} onChange={onChange} catalog={catalog} />;
  } else if (key === "relationshipEffectiveFrom") {
    // Stored as one date per relationship, e.g. { child: "2026-07-01" }, so it needs a box for each.
    const dates = (value as Record<string, string> | null | undefined) ?? {};
    control = (
      <div id={id} className="grid gap-2 sm:grid-cols-2">
        {catalog.relationships.map((o) => (
          <label key={o.value} className="block min-w-0">
            <span className="mb-1 block text-xs text-ink-soft">{o.label}</span>
            <DateInput
              className={invalid ? "border-rose-400 ring-2 ring-rose-100" : ""}
              value={dates[o.value] ?? ""}
              onChange={(e) => {
                const next = { ...dates, [o.value]: e.target.value };
                if (!e.target.value) delete next[o.value];
                onChange(Object.keys(next).length ? next : null);
              }}
            />
          </label>
        ))}
      </div>
    );
  } else {
    switch (entry.control) {
      case "money":
        control = <MoneyInput id={id} valueSen={(value as number | null) ?? null} onChangeSen={onChange} invalid={invalid} />;
        break;
      case "percent":
      case "integer":
        control = (
          <div className="relative">
            <input
              id={id}
              type="number"
              min={key === "submissionWindowDays" ? 1 : 0}
              max={entry.control === "percent" ? 100 : undefined}
              step={entry.control === "integer" ? 1 : "any"}
              className={cls}
              value={value == null ? "" : String(value)}
              onChange={(e) => {
                if (e.target.value === "") { onChange(null); return; }
                const next = e.target.valueAsNumber;
                const min = key === "submissionWindowDays" ? 1 : 0;
                if (!Number.isFinite(next) || next < min || (entry.control === "integer" && !Number.isInteger(next)) || (entry.control === "percent" && next > 100)) return;
                onChange(next);
              }}
            />
            {entry.unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-faint">{entry.unit}</span>}
          </div>
        );
        break;
      case "date":
        control = <DateInput id={id} className={cls} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || null)} />;
        break;
      case "boolean":
        control = (
          <div className="pt-1">
            <Toggle checked={!!value} onChange={onChange} label={entry.label} />
          </div>
        );
        break;
      case "select":
        control = (
          <select id={id} className={cls} value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value || null)}>
            <option value="">—</option>
            {(options ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
        break;
      case "multiselect":
      case "relationships": {
        const opts = entry.control === "relationships" ? catalog.relationships : options ?? [];
        // Flag rules are stored as { flag: true } objects; everything else as string arrays.
        const asObject = value != null && typeof value === "object" && !Array.isArray(value);
        const selected = new Set<string>(value === "all" ? opts.map((o) => o.value) : asObject ? Object.keys(value as Obj).filter((k) => (value as Obj)[k]) : ((value as string[]) ?? []));
        control = (
          <div id={id} className="flex flex-wrap gap-1.5">
            {opts.map((o) => {
              const on = selected.has(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={on}
                  className={`chip border ${on ? "border-brand-500 bg-brand-50 text-brand-800" : "border-stone-200 bg-white text-ink-faint"}`}
                  onClick={() => {
                    const next = new Set(selected);
                    if (on) next.delete(o.value);
                    else next.add(o.value);
                    const arr = opts.map((x) => x.value).filter((v) => next.has(v));
                    onChange(asObject || entry.path.endsWith("flags") || entry.path.endsWith("exceptWhen") || entry.path.endsWith("requires") ? Object.fromEntries(arr.map((v) => [v, true])) : arr);
                  }}
                >
                  {o.label}
                </button>
              );
            })}
            {opts.length === 0 && <span className="text-xs text-ink-faint">Nothing to choose yet</span>}
          </div>
        );
        break;
      }
      case "expenseTypes":
        control = <ExpenseTypePicker value={(value as string[]) ?? []} onChange={onChange} catalog={catalog} />;
        break;
      case "list-text":
        control = (
          <textarea
            id={id}
            rows={Math.min(5, Math.max(2, ((value as unknown[]) ?? []).length + 1))}
            className={cls}
            placeholder="One per line"
            value={Array.isArray(value) ? (value as unknown[]).map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\n") : ""}
            onChange={(e) => onChange(e.target.value.split("\n"))}
            onBlur={(e) => onChange(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))}
          />
        );
        break;
      default:
        control = <input id={id} className={cls} value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value)} placeholder={entry.control === "month-day" ? "MM-DD" : undefined} />;
    }
  }

  if (compact) {
    return (
      <div data-policy-field={path.join(".")} tabIndex={-1}>
        {control}
        {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
      </div>
    );
  }
  const wide = WIDE.has(entry.control) || key === "source" || key === "frequency" || key === "relationshipEffectiveFrom" || key === "notes" || key === "text";
  return (
    <div className={wide ? "sm:col-span-2" : ""} data-policy-field={path.join(".")} tabIndex={-1}>
      <label htmlFor={id} className="label-base" title={entry.help}>
        {entry.label}
      </label>
      {control}
      {error ? <p className="mt-1 text-xs font-medium text-rose-600">{error}</p> : entry.help && !compact ? <p className="mt-1 text-[11px] text-ink-faint">{entry.help}</p> : null}
    </div>
  );
}

function Citations({ value, documents }: { value?: SourceCitation[]; documents: PolicyDocument[] }) {
  if (!value || value.length === 0) return <p className="text-xs text-ink-faint">No source (entered manually)</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {value.map((c, i) => {
        const doc = documents.find((d) => d.id === c.documentId) ?? documents.find((d) => d.fileName === c.fileName);
        const label = `${doc?.title ?? c.fileName}${c.page ? `, p${c.page}` : ""}`;
        return doc ? (
          <a key={i} href={`${doc.fileUrl}${c.page ? `#page=${c.page}` : ""}`} target="_blank" rel="noreferrer" title={`"${c.quote}"`} className="chip max-w-full bg-stone-100 text-ink-soft hover:bg-stone-200">
            <span className="truncate">{label}</span> <ExternalIcon className="h-3 w-3" />
          </a>
        ) : (
          <span key={i} title={`"${c.quote}"`} className="chip max-w-full bg-stone-100 text-ink-soft">
            <span className="truncate">{label}</span>
          </span>
        );
      })}
    </div>
  );
}

function ExpenseTypePicker({ value, onChange, catalog }: { value: string[]; onChange: (v: string[]) => void; catalog: Catalog }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const label = (v: string) => catalog.expenseTypes.find((t) => t.value === v)?.label ?? v;
  const filtered = catalog.expenseTypes.filter((t) => !q || t.label.toLowerCase().includes(q.toLowerCase()) || t.group.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(filtered.map((t) => t.group))];
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((v) => (
          <span key={v} className="chip bg-brand-50 text-brand-800">
            {label(v)}
          </span>
        ))}
        {value.length === 0 && <span className="text-xs text-ink-faint">None</span>}
        <button type="button" className="chip border border-dashed border-stone-300 text-ink-soft hover:border-brand-400" onClick={() => setOpen(true)}>
          Edit
        </button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Expense types" footer={<Button onClick={() => setOpen(false)}>Done</Button>}>
        <div className="relative mb-3">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input className="input-base pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        {groups.map((g) => (
          <div key={g} className="mb-3">
            <p className="label-base">{g}</p>
            <div className="flex flex-wrap gap-1.5">
              {filtered
                .filter((t) => t.group === g)
                .map((t) => {
                  const on = value.includes(t.value);
                  return (
                    <button key={t.value} type="button" aria-pressed={on} onClick={() => toggle(t.value)} className={`chip border ${on ? "border-brand-500 bg-brand-50 text-brand-800" : "border-stone-200 bg-white text-ink-soft"}`}>
                      {on ? "✓ " : ""}
                      {t.label}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </Modal>
    </div>
  );
}

function FrequencyRows({ value, onChange, catalog }: { value: Obj[]; onChange: (v: unknown) => void; catalog: Catalog }) {
  const update = (i: number, patch: Obj) => onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {value.map((r, i) => (
        <div key={i} className="rounded-xl border border-stone-200 p-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input type="number" min={1} className="input-base w-16 py-1.5" value={Number(r.maxCount ?? 1)} onChange={(e) => update(i, { maxCount: Number(e.target.value) })} aria-label="Times" />
            time(s) every
            <input type="number" min={1} className="input-base w-16 py-1.5" value={Number(r.periodYears ?? 1)} onChange={(e) => update(i, { periodYears: Number(e.target.value) })} aria-label="Years" />
            benefit year(s)
            <button type="button" className="ml-auto rounded-lg p-1 text-ink-faint hover:text-rose-600" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove rule">
              <TrashIcon />
            </button>
          </div>
          <div className="mt-2">
            <ExpenseTypePicker value={(r.expenseTypes as string[]) ?? []} onChange={(v) => update(i, { expenseTypes: v })} catalog={catalog} />
          </div>
        </div>
      ))}
      <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => onChange([...value, { expenseTypes: [], maxCount: 1, periodYears: 1 }])}>
        + Add frequency rule
      </button>
    </div>
  );
}
