import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRightIcon } from "./Icons";

type Option<T> = { value: T; label: string };

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** The Dashboard's "Filters" button: a panel with one drop-down list for categories and one for accounts. */
export default function FilterMenu({
  categories,
  accounts,
  selectedCategories,
  selectedAccounts,
  onCategories,
  onAccounts,
}: {
  categories: Option<string>[];
  accounts: Option<number>[];
  selectedCategories: string[];
  selectedAccounts: number[];
  onCategories: (next: string[]) => void;
  onAccounts: (next: number[]) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<"categories" | "accounts" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const count = selectedCategories.length + selectedAccounts.length;

  useEffect(() => {
    if (!open) return;
    const close = () => (setOpen(false), setList(null));
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative flex">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => (setOpen((o) => !o), setList(null))}
        className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-white px-4 text-sm font-bold text-ink transition hover:border-brand-300"
      >
        {t("review.filters")}
        {count > 0 && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">{count}</span>}
        <ChevronRightIcon className={`h-4 w-4 text-ink-faint transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-72 space-y-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-pop">
          <Dropdown
            label={t("review.categories")}
            allLabel={t("review.allCategories")}
            options={categories}
            selected={selectedCategories}
            open={list === "categories"}
            onOpen={() => setList((l) => (l === "categories" ? null : "categories"))}
            onToggle={(v) => onCategories(toggle(selectedCategories, v))}
          />
          <Dropdown
            label={t("review.accounts")}
            allLabel={t("review.allAccounts")}
            options={accounts}
            selected={selectedAccounts}
            open={list === "accounts"}
            onOpen={() => setList((l) => (l === "accounts" ? null : "accounts"))}
            onToggle={(v) => onAccounts(toggle(selectedAccounts, v))}
          />
          {count > 0 && (
            <button type="button" className="text-xs font-bold text-brand-700 hover:underline" onClick={() => (onCategories([]), onAccounts([]))}>
              {t("review.clear")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Dropdown<T extends string | number>({
  label,
  allLabel,
  options,
  selected,
  open,
  onOpen,
  onToggle,
}: {
  label: string;
  allLabel: string;
  options: Option<T>[];
  selected: T[];
  open: boolean;
  onOpen: () => void;
  onToggle: (value: T) => void;
}) {
  const { t } = useTranslation();
  const summary =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? allLabel)
        : t("review.selected", { count: selected.length });

  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ink-faint">{label}</p>
      <button type="button" aria-expanded={open} aria-label={`${label}: ${summary}`} onClick={onOpen} className="input-base flex items-center justify-between gap-2 text-left">
        <span className="truncate">{summary}</span>
        <ChevronRightIcon className={`h-4 w-4 shrink-0 text-ink-faint transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
        <ul className="mt-1 max-h-52 overflow-y-auto rounded-xl border border-stone-200 p-1" aria-label={label}>
          {options.map((o) => (
            <li key={o.value}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-ink hover:bg-brand-50">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={selected.includes(o.value)} onChange={() => onToggle(o.value)} />
                <span className="truncate">{o.label}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
