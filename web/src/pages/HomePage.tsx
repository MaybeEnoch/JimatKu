import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { api, type FeedItem, type TxType } from "../api/client";
import PayReceiptModal from "../components/PayReceiptModal";
import TransactionModal from "../components/TransactionModal";
import { ArrowDownIcon, ArrowUpIcon, CameraIcon, PlusIcon, ReceiptIcon, SearchIcon, TransferIcon } from "../components/Icons";
import { EmptyState, ErrorBanner, SkeletonList } from "../components/ui";
import { useLoad } from "../lib/appState";
import { formatMoney, formatRM } from "../lib/format";
import { categoryLabel, dayLabel, monthRange } from "../lib/ledger";
import { navigate } from "../lib/router";
import { useLedgerRefs } from "../lib/useLedgerRefs";

const PAGE = 120;
type Filter = "all" | TxType;

export default function HomePage() {
  const { t, i18n } = useTranslation();
  const refs = useLedgerRefs();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<{ item: FeedItem | null; type: TxType; n: number } | null>(null);
  const [paying, setPaying] = useState<FeedItem | null>(null);

  const feed = useLoad(() => api.transactions({ types: filter === "all" ? undefined : [filter], q: query.trim() || undefined }), [filter, query]);
  const month = useLoad(() => {
    const r = monthRange();
    return api.review({ ...r, bucket: "day" });
  }, []);

  const refresh = () => {
    feed.refresh();
    month.refresh();
    refs.refresh();
  };

  const days = useMemo(() => {
    const out: { date: string; items: FeedItem[]; spentSen: number }[] = [];
    for (const item of (feed.data?.items ?? []).slice(0, shown)) {
      let day = out[out.length - 1];
      if (!day || day.date !== item.date) {
        day = { date: item.date, items: [], spentSen: 0 };
        out.push(day);
      }
      day.items.push(item);
      if (item.type === "expense") day.spentSen += item.amountSen;
    }
    return out;
  }, [feed.data, shown]);

  const total = feed.data?.items.length ?? 0;
  const noAccounts = refs.accounts.length === 0 && !refs.loading;
  const openAdd = (type: TxType) => {
    setMenu(false);
    setEditing({ item: null, type, n: Date.now() });
  };
  const openItem = (item: FeedItem) => (item.kind === "receipt" ? navigate(`/receipts/${item.receiptId}`) : setEditing({ item, type: item.type, n: Date.now() }));

  const FILTERS: Filter[] = ["all", "expense", "income", "transfer"];

  return (
    <div className="space-y-5 pb-32">
      <section className="grid grid-cols-3 gap-3" aria-label={t("home.thisMonth")}>
        <Stat label={t("home.spent")} tone="text-rose-600" value={month.data ? formatRM(month.data.expenseSen) : "—"} sub={t("home.thisMonth")} />
        <Stat label={t("home.earned")} tone="text-emerald-600" value={month.data ? formatRM(month.data.incomeSen) : "—"} sub={t("home.thisMonth")} />
        <Stat label={t("home.net")} tone={(month.data?.netSen ?? 0) < 0 ? "text-rose-600" : "text-ink"} value={month.data ? formatRM(month.data.netSen) : "—"} sub={t("home.thisMonth")} />
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input className="input-base pl-9" value={query} onChange={(e) => (setQuery(e.target.value), setShown(PAGE))} placeholder={t("home.search")} aria-label={t("home.search")} />
        </div>
        <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label={t("home.filter")}>
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => (setFilter(f), setShown(PAGE))}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${filter === f ? "border-brand-600 bg-brand-600 text-white" : "border-stone-200 bg-white text-ink-soft hover:border-brand-300"}`}
            >
              {f === "all" ? t("home.all") : t(`money.type.${f}`)}
            </button>
          ))}
        </div>
      </div>

      {feed.error && <ErrorBanner message={feed.error} onRetry={feed.refresh} />}
      {feed.loading && !feed.data && <SkeletonList rows={5} />}

      {feed.data && total === 0 && (
        <EmptyState
          title={t(query || filter !== "all" ? "home.noMatch" : "home.emptyTitle")}
          body={query || filter !== "all" ? undefined : t(noAccounts ? "home.emptyNoAccount" : "home.emptyBody")}
        />
      )}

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

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: string }) {
  return (
    <div className="card p-2.5 sm:p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-ink-faint">{label}</p>
      <p className={`mt-1 whitespace-nowrap text-[13px] font-extrabold tabular-nums tracking-tight min-[400px]:text-base sm:text-xl ${tone}`}>{value}</p>
      <p className="hidden text-[11px] text-ink-faint sm:block">{sub}</p>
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

