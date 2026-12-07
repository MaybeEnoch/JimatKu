import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Account, Category, Review } from "../api/client";
import { formatDate, formatMoney } from "../lib/format";
import { categoryLabel } from "../lib/ledger";
import { ChevronRightIcon } from "./Icons";
import { EmptyState } from "./ui";

/** Palette for category slices: distinct hues that hold up in light and dark. */
const SLICES = ["bg-brand-500", "bg-amber-500", "bg-sky-500", "bg-rose-500", "bg-violet-500", "bg-teal-500", "bg-orange-500", "bg-indigo-500", "bg-lime-500", "bg-pink-500"];

export interface InsightFilters {
  cats: string[];
  accs: number[];
}
export const NO_FILTERS: InsightFilters = { cats: [], accs: [] };

/** Home's second view: charts for the chosen period, with category and account filters. */
export default function Insights({
  data,
  accounts,
  categories,
  filters,
  onFilters,
  emptyAction,
}: {
  data: Review | null;
  accounts: Account[];
  categories: Category[];
  filters: InsightFilters;
  onFilters: (f: InsightFilters) => void;
  emptyAction?: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const activeFilters = filters.cats.length + filters.accs.length;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-4 px-1">
          <button type="button" className="flex min-h-9 items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-brand-700" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {t("review.filters")}
            {activeFilters > 0 && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-bold text-brand-800">{activeFilters}</span>}
            <ChevronRightIcon className={`h-4 w-4 transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
          </button>
          <a href="#/statement" className="text-sm font-bold text-brand-700 underline-offset-2 hover:underline">
            {t("review.statementLink")}
          </a>
        </div>
        {open && (
          <div className="card space-y-4 p-4">
            <ChipGroup title={t("review.categories")}>
              {categories.map((c) => (
                <Chip key={c.key} on={filters.cats.includes(c.key)} onClick={() => onFilters({ ...filters, cats: toggle(filters.cats, c.key) })}>
                  {categoryLabel(t, c.key, categories)}
                </Chip>
              ))}
            </ChipGroup>
            <ChipGroup title={t("review.accounts")}>
              {accounts.map((a) => (
                <Chip key={a.id} on={filters.accs.includes(a.id)} onClick={() => onFilters({ ...filters, accs: toggle(filters.accs, a.id) })}>
                  {a.name}
                </Chip>
              ))}
            </ChipGroup>
            {activeFilters > 0 && (
              <button className="text-xs font-bold text-brand-700 hover:underline" onClick={() => onFilters(NO_FILTERS)}>
                {t("review.clear")}
              </button>
            )}
          </div>
        )}
      </section>

      {data && (data.count === 0 ? <EmptyState title={t("review.emptyTitle")} body={t("review.emptyBody")} action={activeFilters === 0 && emptyAction} /> : <Body data={data} categories={categories} />)}
    </div>
  );
}

function Body({ data, categories }: { data: Review; categories: Category[] }) {
  const { t } = useTranslation();
  const refs = { categories };
  const m = (sen: number) => formatMoney(sen, data.baseCurrency);

  return (
    <div className="space-y-5">
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-ink">{t("review.overTime")}</h3>
            <p className="text-xs text-ink-soft">
              {t("review.avgDay")}: <span className="font-bold tabular-nums text-ink">{m(data.avgPerDaySen)}</span>
            </p>
          </div>
          <div className="flex gap-3 text-[11px] font-semibold text-ink-faint">
            <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-rose-500" />{t("review.spent")}</span>
            <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-500" />{t("review.earned")}</span>
          </div>
        </div>
        <Bars data={data} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-4">
          <h3 className="mb-3 text-sm font-extrabold text-ink">{t("review.byCategory")}</h3>
          {data.expenseByCategory.length === 0 ? (
            <p className="text-sm text-ink-faint">{t("review.noSpending")}</p>
          ) : (
            <>
              <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-stone-100" role="img" aria-label={t("review.byCategory")}>
                {data.expenseByCategory.map((c, i) => (
                  <span key={c.category} className={SLICES[i % SLICES.length]} style={{ width: `${c.sharePercent}%` }} title={`${categoryLabel(t, c.category, refs.categories)} ${c.sharePercent}%`} />
                ))}
              </div>
              <ul className="space-y-2.5">
                {data.expenseByCategory.map((c, i) => (
                  <li key={c.category} className="flex items-center gap-3 text-sm">
                    <i className={`h-2.5 w-2.5 shrink-0 rounded-full ${SLICES[i % SLICES.length]}`} />
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">{categoryLabel(t, c.category, refs.categories)}</span>
                    <span className="text-xs text-ink-faint tabular-nums">{c.sharePercent}%</span>
                    <span className="w-24 text-right font-bold tabular-nums text-ink">{m(c.sen)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card p-4">
          <h3 className="mb-3 text-sm font-extrabold text-ink">{t("review.byAccount")}</h3>
          <ul className="space-y-3">
            {data.byAccount.map((a) => {
              const top = Math.max(...data.byAccount.map((x) => Math.max(x.expenseSen, x.incomeSen)), 1);
              return (
                <li key={a.id ?? "none"} className="text-sm">
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="truncate font-semibold text-ink">{a.name || t("review.noAccount")}</span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-faint">
                      {a.expenseSen > 0 && <span className="font-bold text-rose-600">−{m(a.expenseSen)}</span>}
                      {a.incomeSen > 0 && <span className="ml-2 font-bold text-emerald-600">+{m(a.incomeSen)}</span>}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-rose-500" style={{ width: `${(a.expenseSen / top) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {data.largest.length > 0 && (
        <section className="card p-4">
          <h3 className="mb-3 text-sm font-extrabold text-ink">{t("review.largest")}</h3>
          <ul className="divide-y divide-stone-100">
            {data.largest.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{i.note || categoryLabel(t, i.category, refs.categories)}</span>
                  <span className="block truncate text-xs text-ink-faint">
                    {formatDate(i.date)} · {categoryLabel(t, i.category, refs.categories)}
                    {i.accountName ? ` · ${i.accountName}` : ""}
                  </span>
                </span>
                <span className="font-extrabold tabular-nums text-ink">{formatMoney(i.amountSen, i.accountCurrency ?? "MYR")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Grouped bars per bucket: what went out and what came in. */
function Bars({ data }: { data: Review }) {
  const { t, i18n } = useTranslation();
  const top = Math.max(...data.series.map((s) => Math.max(s.expenseSen, s.incomeSen)), 1);
  // Week labels ("7 Dec") are wider than day numbers, so fewer of them fit.
  const fit = data.bucket === "week" ? 5 : 12;
  const dense = data.series.length > (data.bucket === "week" ? 6 : 16);
  const name = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    if (data.bucket === "month") return d.toLocaleDateString(i18n.language, { month: "short" });
    if (data.bucket === "week") return d.toLocaleDateString(i18n.language, { day: "numeric", month: "short" });
    return String(d.getDate());
  };
  const step = Math.ceil(data.series.length / fit);
  return (
    <div role="img" aria-label={t("review.overTime")}>
      <div className="flex h-40 items-end gap-[3px]">
        {data.series.map((s) => (
          <div key={s.start} className="flex h-full min-w-0 flex-1 items-end justify-center gap-px" title={`${name(s.start)}: ${formatMoney(s.expenseSen, data.baseCurrency)} / ${formatMoney(s.incomeSen, data.baseCurrency)}`}>
            <span className="w-full max-w-3 rounded-t bg-rose-500" style={{ height: `${(s.expenseSen / top) * 100}%`, minHeight: s.expenseSen ? 2 : 0 }} />
            <span className="w-full max-w-3 rounded-t bg-emerald-500" style={{ height: `${(s.incomeSen / top) * 100}%`, minHeight: s.incomeSen ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[3px] text-[10px] text-ink-faint">
        {data.series.map((s, i) => (
          <span key={s.start} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
            {!dense || i % step === 0 ? name(s.start) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function ChipGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-faint">{title}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand-600 bg-brand-600 text-white" : "border-stone-200 bg-white text-ink-soft hover:border-brand-300"}`}>
      {children}
    </button>
  );
}

