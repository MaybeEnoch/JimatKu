import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { api, type FeedItem, type TxType } from "../api/client";
import Insights, { NO_FILTERS } from "../components/Insights";
import PayReceiptModal from "../components/PayReceiptModal";
import TransactionModal from "../components/TransactionModal";
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, CameraIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, ReceiptIcon, SearchIcon, TransferIcon } from "../components/Icons";
import { Button, EmptyState, ErrorBanner, Field, SkeletonList } from "../components/ui";
import { useAppState, useLoad } from "../lib/appState";
import { formatMoney, formatRM } from "../lib/format";
import { categoryLabel, dayLabel } from "../lib/ledger";
import { PERIODS, periodLabel, rangeFor, shiftAnchor, type Period } from "../lib/period";
import { navigate } from "../lib/router";
import { useLedgerRefs } from "../lib/useLedgerRefs";

const PAGE = 120;
type Filter = "all" | TxType;
export type HomeView = "transactions" | "insights";
const VIEWS: { id: HomeView; href: string }[] = [
  { id: "transactions", href: "#/home" },
  { id: "insights", href: "#/dashboard" },
];

/** The period last looked at, so coming back from a receipt does not jump to the current month. */
let remembered: { profileId: number | undefined; period: Period; anchor: Date; custom: { from: string; to: string } } | null = null;

/** One period and its totals on top; below, either the transactions or the charts. */
export default function HomePage({ view }: { view: HomeView }) {
  const { t, i18n } = useTranslation();
  const profileId = useAppState().activeProfile?.id;
  const start = remembered?.profileId === profileId ? remembered : null;
  const [period, setPeriod] = useState<Period>(start?.period ?? "month");
  const [anchor, setAnchor] = useState(() => start?.anchor ?? new Date());
  const [custom, setCustom] = useState(() => start?.custom ?? rangeFor("month", new Date()));
  useEffect(() => {
    remembered = { profileId, period, anchor, custom };
  }, [profileId, period, anchor, custom]);
  const [insightFilters, setInsightFilters] = useState(NO_FILTERS);
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const refs = useLedgerRefs();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<{ item: FeedItem | null; type: TxType; n: number } | null>(null);
  const [paying, setPaying] = useState<FeedItem | null>(null);

  const range = period === "custom" ? custom : rangeFor(period, anchor);
  const validRange = range.from.length === 10 && range.to.length === 10 && range.from <= range.to;
  const label = validRange ? periodLabel(period, range, i18n.language) : "";
  // The filters belong to Insights, so the totals ignore them on the transactions view.
  const { cats, accs } = view === "insights" ? insightFilters : NO_FILTERS;
  const review = useLoad(() => (validRange ? api.review({ ...range, categories: cats, accounts: accs }) : Promise.resolve(null)), [range.from, range.to, cats.join(","), accs.join(",")]);
  const totals = review.data;
  const money = (sen: number | undefined) => (totals && sen !== undefined ? formatMoney(sen, totals.baseCurrency) : "—");
  const before = totals?.previous.expenseSen ?? 0;
  const change = totals && before > 0 ? Math.round(((totals.expenseSen - before) / before) * 100) : null;

  // Every transaction, or every match while searching: a search is never limited to the period.
  const search = query.trim();
  const feed = useLoad(() => api.transactions({ q: search || undefined }), [search]);
  const all = useMemo(() => feed.data?.items ?? [], [feed.data]);
  const unassigned = useMemo(() => all.filter((i) => i.kind === "receipt"), [all]);
  const showUnassigned = onlyUnassigned && !search && unassigned.length > 0;
  const ofType = useMemo(() => (filter === "all" ? all : all.filter((i) => i.type === filter)), [all, filter]);
  const items = useMemo(
    () => (showUnassigned ? unassigned : search ? ofType : ofType.filter((i) => i.date >= range.from && i.date <= range.to)),
    [showUnassigned, unassigned, search, ofType, range.from, range.to]
  );
  const latest = (view === "insights" ? all.find((i) => i.type !== "transfer") : ofType[0])?.date;

  const pickPeriod = (p: Period) => {
    if (p === "custom" && period !== "custom") setCustom(rangeFor(period, anchor));
    setPeriod(p);
    setShown(PAGE);
  };
  const move = (dir: -1 | 1) => {
    if (period !== "custom") setAnchor(shiftAnchor(period, anchor, dir));
    setShown(PAGE);
  };
  const latestMonth = latest ? new Date(`${latest}T00:00:00`) : null;
  const goToLatest = latestMonth && (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => {
        setPeriod("month");
        setAnchor(latestMonth);
      }}
    >
      {t("home.goTo", { period: periodLabel("month", rangeFor("month", latestMonth), i18n.language) })}
    </Button>
  );

  const refresh = () => {
    feed.refresh();
    review.refresh();
    refs.refresh();
  };

  const days = useMemo(() => {
    const out: { date: string; items: FeedItem[]; spentSen: number }[] = [];
    for (const item of items.slice(0, shown)) {
      let day = out[out.length - 1];
      if (!day || day.date !== item.date) {
        day = { date: item.date, items: [], spentSen: 0 };
        out.push(day);
      }
      day.items.push(item);
      if (item.type === "expense") day.spentSen += item.amountSen;
    }
    return out;
  }, [items, shown]);

  const total = items.length;
  const noAccounts = refs.accounts.length === 0 && !refs.loading;
  const openAdd = (type: TxType) => {
    setMenu(false);
    setEditing({ item: null, type, n: Date.now() });
  };
  const openItem = (item: FeedItem) => (item.kind === "receipt" ? navigate(`/receipts/${item.receiptId}`) : setEditing({ item, type: item.type, n: Date.now() }));

  const FILTERS: Filter[] = ["all", "expense", "income", "transfer"];

  return (
    <div className="space-y-5 pb-32">
      {/* The page's one solid block: which view, and what the period adds up to. */}
      <div className="rounded-3xl bg-panel p-2 text-white">
        <nav aria-label={t("home.view")} className="flex gap-1">
          {VIEWS.map((v) => (
            <a
              key={v.id}
              href={v.href}
              aria-current={view === v.id ? "page" : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-2xl px-4 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${view === v.id ? "bg-white/15 text-white" : "text-panel-soft hover:bg-white/10 hover:text-white"}`}
            >
              {t(`home.views.${v.id}`)}
            </a>
          ))}
        </nav>

        <dl className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-4 pb-5 pt-6 sm:px-5" aria-label={label}>
          <div>
            <dt className="text-sm font-semibold text-panel-soft">{t("home.spent")}</dt>
            <dd className="mt-1 whitespace-nowrap text-4xl font-extrabold leading-none tabular-nums tracking-tight sm:text-5xl">{money(totals?.expenseSen)}</dd>
            {change !== null && (
              <dd className={`mt-2.5 flex items-center gap-1 text-xs font-semibold ${change > 0 ? "text-panel-bad" : "text-panel-good"}`}>
                {change !== 0 && (change > 0 ? <ArrowUpIcon className="h-3.5 w-3.5" /> : <ArrowDownIcon className="h-3.5 w-3.5" />)}
                {t("review.vsPrev", { percent: Math.abs(change) })}
              </dd>
            )}
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <Total label={t("home.earned")} value={money(totals?.incomeSen)} />
            <Total label={t("home.net")} value={money(totals?.netSen)} />
          </div>
        </dl>
      </div>

      <section className="!-mb-2 space-y-3 pt-3" aria-label={t("review.period")}>
        <div className="flex items-center gap-1">
          {period !== "custom" && (
            <button type="button" className="-ml-3 rounded-xl p-3 text-ink-soft hover:bg-brand-50 hover:text-brand-700" aria-label={t("review.prev")} onClick={() => move(-1)}>
              <ChevronLeftIcon className="h-5 w-5" />
            </button>
          )}
          <h2 className="min-w-0 text-lg font-extrabold tracking-tight text-ink sm:text-xl" aria-live="polite">
            {label}
          </h2>
          {period !== "custom" && (
            <button type="button" className="rounded-xl p-3 text-ink-soft hover:bg-brand-50 hover:text-brand-700" aria-label={t("review.next")} onClick={() => move(1)}>
              <ChevronRightIcon className="h-5 w-5" />
            </button>
          )}
          <select className="ml-auto min-h-11 shrink-0 cursor-pointer rounded-xl bg-transparent px-2 text-sm font-semibold text-ink-soft hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 [&>option]:bg-surface" aria-label={t("review.period")} value={period} onChange={(e) => pickPeriod(e.target.value as Period)}>
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`review.periods.${p}`)}
              </option>
            ))}
          </select>
        </div>
        {period === "custom" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("review.from")} htmlFor="rv-from">
              <input id="rv-from" type="date" className="input-base" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            </Field>
            <Field label={t("review.to")} htmlFor="rv-to">
              <input id="rv-to" type="date" className="input-base" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </Field>
          </div>
        )}
        {!validRange && <p className="text-sm font-semibold text-rose-600">{t("review.badRange")}</p>}
      </section>

      {review.error && <ErrorBanner message={review.error} onRetry={review.refresh} />}
      {view === "insights" ? (
        <>
          {review.loading && !totals && <SkeletonList rows={4} />}
          <Insights data={totals} accounts={refs.accounts} categories={refs.categories} filters={insightFilters} onFilters={setInsightFilters} emptyAction={goToLatest} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative min-w-56 flex-1">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input className="input-base pl-9" value={query} onChange={(e) => (setQuery(e.target.value), setOnlyUnassigned(false), setShown(PAGE))} placeholder={t("home.search")} aria-label={t("home.search")} />
            </div>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("home.filter")}>
              {FILTERS.map((f) => (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f && !showUnassigned}
                  onClick={() => (setFilter(f), setOnlyUnassigned(false), setShown(PAGE))}
                  className={`min-h-9 shrink-0 rounded-full px-3 text-sm font-semibold transition-colors ${filter === f && !showUnassigned ? "bg-brand-100 text-brand-800" : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"}`}
                >
                  {f === "all" ? t("home.all") : t(`money.type.${f}`)}
                </button>
              ))}
            </div>
          </div>

          {feed.error && <ErrorBanner message={feed.error} onRetry={feed.refresh} />}
          {feed.loading && !feed.data && <SkeletonList rows={5} />}

          {search && feed.data && <p className="text-xs text-ink-soft">{t("home.searchAll")}</p>}
          {!search && unassigned.length > 0 && (
            <div className="!mt-2 flex flex-wrap items-center gap-x-2 px-1 text-sm text-ink-soft">
              <AlertIcon className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{t("home.needAccount", { count: unassigned.length })}</span>
              <button type="button" className="min-h-9 px-1 font-bold text-brand-700 underline-offset-2 hover:underline" onClick={() => (setOnlyUnassigned(!showUnassigned), setShown(PAGE))}>
                {showUnassigned ? t("home.backTo", { period: label }) : t("home.showThem")}
              </button>
            </div>
          )}

          {feed.data &&
            total === 0 &&
            (search ? (
              <EmptyState title={t("home.noMatch")} />
            ) : all.length === 0 ? (
              <EmptyState title={t("home.emptyTitle")} body={t(noAccounts ? "home.emptyNoAccount" : "home.emptyBody")} />
            ) : (
              validRange && <EmptyState title={t("home.emptyPeriod", { period: label })} action={goToLatest} />
            ))}

          <div className="space-y-5">
            {days.map((day) => (
              <section key={day.date} aria-label={dayLabel(t, day.date, i18n.language)}>
                <div className="mb-1.5 flex items-baseline justify-between px-1">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">{dayLabel(t, day.date, i18n.language)}</h3>
                  {day.spentSen > 0 && <span className="text-xs font-semibold text-ink-faint tabular-nums">{t("home.daySpent", { amount: formatRM(day.spentSen) })}</span>}
                </div>
                <ul className="card divide-y divide-stone-100 overflow-hidden">
                  {day.items.map((item) => (
                    <Row key={item.id} item={item} categories={refs.categories} onOpen={() => openItem(item)} onPay={() => setPaying(item)} />
                  ))}
                </ul>
              </section>
            ))}
            {total > shown && (
              <button className="mx-auto block rounded-full border border-stone-300 px-5 py-2 text-sm font-semibold text-ink-soft hover:border-brand-400" onClick={() => setShown((n) => n + PAGE)}>
                {t("home.showMore", { count: total - shown })}
              </button>
            )}
          </div>
        </>
      )}

      {/* The round "+" : scan a receipt, or add an expense, income or transfer by hand. */}
      <div className="fixed bottom-[calc(5.875rem+env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end gap-3 sm:bottom-28 sm:right-8 md:bottom-8">
        <AnimatePresence>
          {menu && (
            <motion.ul
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              className="card w-56 overflow-hidden p-1.5 shadow-pop"
              role="menu"
            >
              {(
                [
                  { id: "snap", label: t("home.menu.scan"), Icon: CameraIcon, tone: "bg-brand-100 text-brand-700", run: () => navigate("/snap") },
                  { id: "expense", label: t("home.menu.expense"), Icon: ArrowUpIcon, tone: "bg-rose-100 text-rose-600", run: () => openAdd("expense") },
                  { id: "income", label: t("home.menu.income"), Icon: ArrowDownIcon, tone: "bg-emerald-100 text-emerald-600", run: () => openAdd("income") },
                  { id: "transfer", label: t("home.menu.transfer"), Icon: TransferIcon, tone: "bg-sky-100 text-sky-600", run: () => openAdd("transfer") },
                ] as const
              ).map(({ id, label, Icon, tone, run }) => (
                <li key={id} role="none">
                  <button role="menuitem" onClick={() => (setMenu(false), run())} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-ink hover:bg-brand-50">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full ${tone}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    {label}
                  </button>
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>
        <button
          onClick={() => setMenu((m) => !m)}
          aria-label={t(menu ? "home.menu.close" : "home.menu.open")}
          aria-expanded={menu}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-pop transition hover:bg-brand-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-200 active:scale-95"
        >
          <motion.span animate={{ rotate: menu ? 45 : 0 }} transition={{ type: "spring", stiffness: 400, damping: 25 }}>
            <PlusIcon className="h-7 w-7" />
          </motion.span>
        </button>
      </div>
      {menu && <button aria-hidden tabIndex={-1} className="fixed inset-0 z-[35] cursor-default" onClick={() => setMenu(false)} />}

      {editing && (
        <TransactionModal
          key={editing.n}
          open
          item={editing.item}
          type={editing.type}
          accounts={refs.accounts}
          categories={refs.categories}
          groups={refs.groups}
          currencies={refs.currencyCodes}
          onAccountsChanged={refs.refresh}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      {paying && <PayReceiptModal key={paying.id} item={paying} accounts={refs.accounts} currencies={refs.currencyCodes} onAccountsChanged={refs.refresh} onClose={() => setPaying(null)} onSaved={refresh} />}
    </div>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-panel-soft">{label}</dt>
      <dd className="mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums sm:text-xl">{value}</dd>
    </div>
  );
}

function Row({ item, categories, onOpen, onPay }: { item: FeedItem; categories: import("../api/client").Category[]; onOpen: () => void; onPay: () => void }) {
  const { t } = useTranslation();
  const isTransfer = item.type === "transfer";
  const Icon = isTransfer ? TransferIcon : item.kind === "receipt" ? ReceiptIcon : item.type === "income" ? ArrowDownIcon : ArrowUpIcon;
  const tone = isTransfer ? "bg-sky-100 text-sky-600" : item.type === "income" ? "bg-emerald-100 text-emerald-600" : "bg-rose-100 text-rose-600";
  const title = isTransfer ? t("money.type.transfer") : item.note || categoryLabel(t, item.category, categories);
  const where = isTransfer
    ? `${item.accountName} → ${item.toAccountName}`
    : item.accountName
      ? t(item.type === "income" ? "home.into" : "home.from", { account: item.accountName })
      : null;
  const amount = (
    <span className={`shrink-0 text-sm font-extrabold tabular-nums ${isTransfer ? "text-sky-700" : item.type === "income" ? "text-emerald-600" : "text-ink"}`}>
      {isTransfer ? "" : item.type === "income" ? "+" : "−"}
      {formatMoney(item.amountSen, item.accountCurrency ?? "MYR")}
    </span>
  );
  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-3 transition hover:bg-brand-50/60">
        <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone}`}>
            <Icon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-ink">{title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-faint">
              {!isTransfer && <span className="chip bg-stone-100 text-ink-soft">{categoryLabel(t, item.category, categories)}</span>}
              {where && <span className="truncate">{where}</span>}
              {item.groupName && <span className="chip bg-violet-100 text-violet-700">{item.groupName}</span>}
              {item.kind === "receipt" && <span className="chip bg-amber-100 text-amber-700">{t("home.receipt")}</span>}
            </span>
          </span>
          {amount}
        </button>
        {item.kind === "receipt" && (
          <button onClick={onPay} className="shrink-0 rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-bold text-brand-700 hover:border-brand-400">
            {t("home.assign")}
          </button>
        )}
      </div>
    </li>
  );
}

