import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Category, type Review } from "../api/client";
import FilterMenu from "../components/FilterMenu";
import { ChevronLeftIcon, ChevronRightIcon } from "../components/Icons";
import { EmptyState, ErrorBanner, SkeletonList } from "../components/ui";
import { useLoad } from "../lib/appState";
import { formatDate, formatMoney } from "../lib/format";
import { categoryLabel } from "../lib/ledger";
import { clampToCurrentPeriod, rangeFor, shiftAnchor } from "../lib/period";
import { useLedgerRefs } from "../lib/useLedgerRefs";

/** Palette for category slices: distinct hues that hold up in light and dark. */
const SLICES = ["bg-brand-500", "bg-amber-500", "bg-sky-500", "bg-rose-500", "bg-violet-500", "bg-teal-500", "bg-orange-500", "bg-indigo-500", "bg-lime-500", "bg-pink-500"];

export default function DashboardPage() {
  const { t, i18n } = useTranslation();
  const refs = useLedgerRefs();
  const [period, setPeriod] = useState<"month" | "year">("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [cats, setCats] = useState<string[]>([]);
  const [accs, setAccs] = useState<number[]>([]);
  const range = rangeFor(period, anchor);
  const canGoNext = rangeFor(period, shiftAnchor(period, anchor, 1)).from <= rangeFor(period, new Date()).from;
  const review = useLoad(() => api.review({ ...range, categories: cats, accounts: accs }), [range.from, range.to, cats.join(","), accs.join(",")]);
  const data = review.data;
  const categoryOptions = [...refs.categories.filter((c) => c.kind === "expense"), ...refs.categories.filter((c) => c.kind === "income")].map((c) => ({
    value: c.key,
    label: categoryLabel(t, c.key, refs.categories),
  }));

  const label = useMemo(() => {
    const loc = i18n.language;
    const f = new Date(`${range.from}T00:00:00`);
    return period === "month"
      ? f.toLocaleDateString(loc, { month: "long", year: "numeric" })
      : String(f.getFullYear());
  }, [range.from, period, i18n.language]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-ink">{t("review.title")}</h2>
          <p className="text-sm text-ink-soft">{t("review.subtitle")}</p>
        </div>
        <a href="#/statement" className="text-sm font-bold text-brand-700 hover:underline">
          {t("review.statementLink")}
        </a>
      </header>

      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label={t("review.period")}>
        {(["month", "year"] as const).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={period === p}
            onClick={() => { setAnchor((a) => clampToCurrentPeriod(p, a)); setPeriod(p); }}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${period === p ? "border-brand-600 bg-brand-600 text-white" : "border-stone-200 bg-white text-ink-soft hover:border-brand-300"}`}
          >
            {t(`review.periods.${p}`)}
          </button>
        ))}
      </div>

      <div className="flex items-stretch gap-2">
        <div className="flex min-w-0 flex-1 items-center justify-between rounded-2xl border border-stone-200 bg-white px-2 py-1.5">
          <button className="rounded-xl p-2 text-ink-soft hover:bg-brand-50" aria-label={t("review.prev")} onClick={() => setAnchor((a) => shiftAnchor(period, a, -1))}>
            <ChevronLeftIcon className="h-5 w-5" />
          </button>
          <span className="text-sm font-extrabold text-ink" aria-live="polite">{label}</span>
          <button className="rounded-xl p-2 text-ink-soft hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent" aria-label={t("review.next")} disabled={!canGoNext} onClick={() => setAnchor((a) => clampToCurrentPeriod(period, shiftAnchor(period, a, 1)))}>
            <ChevronRightIcon className="h-5 w-5" />
          </button>
        </div>
        <FilterMenu
          categories={categoryOptions}
          accounts={refs.accounts.map((a) => ({ value: a.id, label: a.name }))}
          selectedCategories={cats}
          selectedAccounts={accs}
          onCategories={setCats}
          onAccounts={setAccs}
        />
      </div>

      {review.error && <ErrorBanner message={review.error} onRetry={review.refresh} />}
      {review.loading && !data && <SkeletonList rows={4} />}

      {data && (data.count === 0 ? <EmptyState title={t("review.emptyTitle")} body={t("review.emptyBody")} /> : <Body data={data} categories={refs.categories} />)}
    </div>
  );
}

function Body({ data, categories }: { data: Review; categories: Category[] }) {
  const { t } = useTranslation();
  const refs = { categories };
  const m = (sen: number) => formatMoney(sen, data.baseCurrency);
  const delta = (now: number, before: number) => (before === 0 ? null : Math.round(((now - before) / before) * 100));
  const spentDelta = delta(data.expenseSen, data.previous.expenseSen);

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 2xl:grid-cols-4" aria-label={t("review.summary")}>
        <Card label={t("review.spent")} value={m(data.expenseSen)} tone="text-rose-600">
          {spentDelta !== null && (
            <span className={`text-[11px] font-bold ${spentDelta > 0 ? "text-rose-600" : "text-emerald-600"}`}>
              {spentDelta > 0 ? "▲" : spentDelta < 0 ? "▼" : "•"} {t("review.vsPrev", { percent: Math.abs(spentDelta) })}
            </span>
          )}
        </Card>
        <Card label={t("review.earned")} value={m(data.incomeSen)} tone="text-emerald-600" />
        <Card label={t("review.net")} value={m(data.netSen)} tone={data.netSen < 0 ? "text-rose-600" : "text-ink"} />
        <Card label={t("review.avgDay")} value={m(data.avgPerDaySen)} tone="text-ink" />
      </section>

      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-ink">{t("review.overTime")}</h3>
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

function Card({ label, value, tone, children }: { label: string; value: string; tone: string; children?: React.ReactNode }) {
  return (
    <div className="card p-3.5">
      <p className="text-[11px] font-bold uppercase tracking-wide text-ink-faint">{label}</p>
      <p className={`mt-1 whitespace-nowrap text-base font-extrabold tabular-nums sm:text-lg ${tone}`}>{value}</p>
      <div className="min-h-4">{children}</div>
    </div>
  );
}

/** Grouped bars per bucket: what went out and what came in. */
function Bars({ data }: { data: Review }) {
  const { t, i18n } = useTranslation();
  const top = Math.max(...data.series.map((s) => Math.max(s.expenseSen, s.incomeSen)), 1);
  const dense = data.series.length > 16;
  const name = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    if (data.bucket === "month") return d.toLocaleDateString(i18n.language, { month: "short" });
    if (data.bucket === "week") return d.toLocaleDateString(i18n.language, { day: "numeric", month: "short" });
    return String(d.getDate());
  };
  const step = Math.ceil(data.series.length / 12);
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
          <span key={s.start} className="min-w-0 flex-1 truncate text-center">
            {!dense || i % step === 0 ? name(s.start) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
