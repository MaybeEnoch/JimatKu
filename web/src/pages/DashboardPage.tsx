import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Claim, ClaimStatus, CompanyBalanceRow, ReliefRecord, Reminder } from "../api/types";
import { AlertIcon, BriefcaseIcon, ChannelIcon, CheckIcon, ClockIcon, ReceiptIcon, ShieldIcon, WalletIcon, XIcon } from "../components/Icons";
import { Button, CountUpRM, Disclaimer, EmptyState, ErrorBanner, SkeletonCard, SkeletonList, StatusChip, useToast } from "../components/ui";
import { useLoad } from "../lib/appState";
import { daysLeftLabel, formatDate, formatRM } from "../lib/format";
import { navigate } from "../lib/router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

const YEAR = 2026;

export default function DashboardPage() {
  return (
    <div className="space-y-5">
      <SummaryCards />
      <Reminders />
      <BalancesSection />
      <ClaimsSection />
      <ReliefSection />
      <RecentReceipts />
    </div>
  );
}

const TILE_TONES = {
  brand: "bg-brand-600 text-white",
  emerald: "bg-emerald-100 text-emerald-700",
  sky: "bg-sky-100 text-sky-700",
  violet: "bg-violet-100 text-violet-700",
  amber: "bg-amber-100 text-amber-700",
  neutral: "bg-stone-100 text-stone-500",
} as const;

/** The team's stat tile: tinted icon square, big number, small caps label. */
function StatTile({ label, sen, tone, icon, delay }: { label: string; sen: number; tone: keyof typeof TILE_TONES; icon: ReactNode; delay: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="card flex flex-col gap-1.5 p-3.5">
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${TILE_TONES[tone]}`}>{icon}</span>
      <p className="truncate text-lg font-extrabold leading-tight tracking-tight tabular-nums text-ink sm:text-xl">
        <CountUpRM sen={sen} />
      </p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{label}</p>
    </motion.div>
  );
}

function SummaryCards() {
  const { t } = useTranslation();
  const { data, error, refresh } = useLoad(() => api.summary(YEAR));
  if (error) return <ErrorBanner message={error} onRetry={refresh} />;
  if (!data)
    return (
      <div className="grid grid-cols-3 gap-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  const tiles = [
    { label: t("dash.leftToClaim"), sen: data.pendingClaimsSen, tone: "brand", icon: <WalletIcon className="h-5 w-5" /> },
    { label: t("dash.receivedSoFar"), sen: data.receivedSen, tone: "emerald", icon: <CheckIcon className="h-5 w-5" /> },
    { label: t("dash.estTaxSaved"), sen: data.estTaxSavedSen, tone: "violet", icon: <ChannelIcon channel="tax" className="h-5 w-5" /> },
    { label: t("dash.insurancePays"), sen: data.insurancePaysSen, tone: "sky", icon: <ShieldIcon className="h-5 w-5" /> },
    { label: t("dash.companyPays"), sen: data.companyPaysSen, tone: "emerald", icon: <BriefcaseIcon className="h-5 w-5" /> },
    { label: t("dash.taxReliefYa", { ya: data.year }), sen: data.reliefSen, tone: "violet", icon: <ReceiptIcon className="h-5 w-5" /> },
  ] as const;
  return (
    <section>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t, i) => (
          <StatTile key={t.label} label={t.label} sen={t.sen} tone={t.tone} icon={t.icon} delay={i * 0.05} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <Disclaimer text={t("dash.reliefDisclaimer")} />
        <p className="text-xs text-ink-faint">
          {data.receiptsCount === 1 ? t("dash.receiptOne", { amount: formatRM(data.outOfPocketSen) }) : t("dash.receiptsCount", { count: data.receiptsCount, amount: formatRM(data.outOfPocketSen) })}
          {data.missingReceiptsCount > 0 && (
            <a href="#/receipts?missing=1" className="ml-2 font-semibold text-violet-700">
              {data.missingReceiptsCount === 1 ? t("dash.missingLinkOne") : t("dash.missingLink", { count: data.missingReceiptsCount })}
            </a>
          )}
          {data.needsReviewCount > 0 && (
            <a href="#/receipts" className="ml-2 font-semibold text-amber-700">
              {t("dash.needReview", { count: data.needsReviewCount })}
            </a>
          )}
          <a href="#/expenses" className="ml-2 font-semibold text-brand-700">
            {t("dash.expensesLink")}
          </a>
          <a href="#/statement" className="ml-2 font-semibold text-brand-700">
            {t("dash.statementLink")}
          </a>
        </p>
      </div>
    </section>
  );
}

const SEVERITY = {
  urgent: { box: "border-rose-200 bg-rose-50 text-rose-900", icon: "bg-rose-100 text-rose-600" },
  warning: { box: "border-amber-200 bg-amber-50 text-amber-900", icon: "bg-amber-100 text-amber-600" },
  info: { box: "border-sky-200 bg-sky-50 text-sky-900", icon: "bg-sky-100 text-sky-600" },
} as const;

function Reminders() {
  const { t } = useTranslation();
  const { data, error } = useLoad(() => api.reminders());
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set(JSON.parse(sessionStorage.getItem("jk-dismissed") ?? "[]") as string[]));
  const [showAll, setShowAll] = useState(false);
  if (error || !data) return null;
  const list = data.reminders.filter((r) => !dismissed.has(r.id));
  if (list.length === 0) return null;
  const dismiss = (r: Reminder) => {
    const next = new Set(dismissed).add(r.id);
    setDismissed(next);
    sessionStorage.setItem("jk-dismissed", JSON.stringify([...next]));
  };
  // Reminder titles/details arrive as English sentences from the server; rebuild the
  // sentence in the active language from the reminder's own data (id prefix = type).
  const localTitle = (r: Reminder): string => {
    const type = r.id.split(":")[0];
    switch (type) {
      case "review": {
        // server title: "Check <merchant>"
        const who = r.title.replace(/^Check\s+/i, "");
        return t("reminder.reviewTitle", { who });
      }
      default:
        return r.title;
    }
  };
  const localDetail = (r: Reminder): string => {
    const type = r.id.split(":")[0];
    if (type === "review" && r.detail.startsWith("This receipt needs your review")) return t("reminder.reviewDetail");
    return r.detail;
  };
  const localAction = (r: Reminder): string => {
    if (r.action.label === "Review") return t("reminder.reviewAction");
    if (r.action.label === "Open claims") return t("reminder.openClaims");
    if (r.action.label === "See balances") return t("reminder.seeBalances");
    if (r.action.label === "See tax relief") return t("reminder.seeTaxRelief");
    return r.action.label;
  };
  return (
    <section className="space-y-2">
      <AnimatePresence initial={false}>
        {list.slice(0, showAll ? list.length : 3).map((r) => (
          <motion.div key={r.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-4 ${SEVERITY[r.severity].box}`}>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${SEVERITY[r.severity].icon}`}>
              {r.severity === "info" ? <ClockIcon className="h-5 w-5" /> : <AlertIcon className="h-5 w-5" />}
            </span>
            <div className="min-w-[12rem] flex-1">
              <p className="text-sm font-bold">{localTitle(r)}</p>
              <p className="mt-0.5 text-sm leading-snug opacity-80">{localDetail(r)}</p>
            </div>
            <span className="sr-only">Severity: {r.severity}</span>
            <Button size="sm" variant="secondary" onClick={() => (window.location.hash = r.action.href.replace(/^#?/, "#"))}>
              {localAction(r)}
            </Button>
            <button type="button" onClick={() => dismiss(r)} className="rounded-lg p-1 opacity-60 hover:opacity-100" aria-label={t("dash.dismissReminder")}>
              <XIcon className="h-4 w-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
      {list.length > 3 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full text-center text-xs font-semibold text-brand-700 hover:underline">
          {showAll ? t("dash.showFewer") : list.length - 3 === 1 ? t("dash.showMoreOne") : t("dash.showMore", { count: list.length - 3 })}
        </button>
      )}
    </section>
  );
}

function StackBar({ paid, submitted, pending, limit, colour }: { paid: number; submitted: number; pending: number; limit: number | null; colour: string }) {
  const max = limit ?? Math.max(1, paid + submitted + pending);
  const pct = (v: number) => `${Math.min(100, (v / Math.max(1, max)) * 100)}%`;
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100" role="img" aria-label={`Paid ${formatRM(paid)}, submitted ${formatRM(submitted)}, pending ${formatRM(pending)}`}>
      <motion.div className={`${colour} h-full`} initial={{ width: 0 }} animate={{ width: pct(paid) }} transition={{ duration: 0.6 }} />
      <motion.div className={`${colour} h-full opacity-60`} initial={{ width: 0 }} animate={{ width: pct(submitted) }} transition={{ duration: 0.6, delay: 0.1 }} />
      <motion.div className={`${colour} h-full opacity-30`} initial={{ width: 0 }} animate={{ width: pct(pending) }} transition={{ duration: 0.6, delay: 0.2 }} />
    </div>
  );
}

/** Relief radar: solid violet = confirmed by a receipt, striped = possible (no receipt yet). */
function ReliefRadarBar({ used, possible, limit }: { used: number; possible: number; limit: number }) {
  const max = Math.max(1, limit, used + possible);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div
      className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100"
      role="img"
      aria-label={`Confirmed ${formatRM(used)}, possible ${formatRM(possible)}, limit ${formatRM(limit)}`}
    >
      <motion.div className="h-full bg-violet-500" initial={{ width: 0 }} animate={{ width: pct(used) }} transition={{ duration: 0.6 }} />
      <motion.div
        className="h-full bg-violet-400"
        style={{ backgroundImage: "repeating-linear-gradient(45deg, rgba(255,255,255,0.45) 0 4px, transparent 4px 8px)" }}
        initial={{ width: 0 }}
        animate={{ width: pct(possible) }}
        transition={{ duration: 0.6, delay: 0.15 }}
      />
    </div>
  );
}

function scopeLabel(b: CompanyBalanceRow, t: TFunction): string {
  if (b.scope === "family") return t("dash.family");
  if (b.scope === "employee") return t("dash.you");
  return b.memberName ?? t("dash.perPerson");
}

function BalancesSection() {
  const { t } = useTranslation();
  const { data, error, refresh } = useLoad(() => api.balances());
  if (error) return <ErrorBanner message={error} onRetry={refresh} />;
  if (!data) return <SkeletonCard />;
  // Per-person benefits: one row per member who used it; the summary row only when nobody has.
  const company = data.company.filter(
    (b) => !(b.scope === "per_person" && b.memberId === null && data.company.some((x) => x.benefitId === b.benefitId && x.memberId !== null))
  );
  return (
    <section>
      <div className="grid gap-4">
        <div className="card p-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <BriefcaseIcon className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-ink">{t("dash.companyBenefits")}</h3>
          </div>
          <ul className="mt-4 space-y-4">
            {company.map((b) => (
              <li key={`${b.benefitId}-${b.memberId ?? "all"}`}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold">
                    {b.name} <span className="text-xs font-normal text-ink-faint">· {scopeLabel(b, t)}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-soft">
                    {b.limitSen == null ? t("dash.used", { amount: formatRM(b.usedSen) }) : b.remainingSen == null ? t("dash.each", { amount: formatRM(b.limitSen) }) : t("dash.left", { amount: formatRM(b.remainingSen) })}
                  </span>
                </div>
                <div className="mt-1">
                  <StackBar paid={b.paidSen} submitted={b.submittedSen} pending={b.pendingSen} limit={b.limitSen} colour="bg-emerald-500" />
                </div>
              </li>
            ))}
          </ul>
          {data.company[0] && <p className="mt-3 text-[11px] text-ink-faint">{t("dash.resetsAfter", { date: formatDate(data.company[0].periodEnd) })}</p>}
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
              <ShieldIcon className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-ink">{t("dash.insurance")}</h3>
          </div>
          {!data.insurance ? (
            <p className="mt-3 text-sm text-ink-faint">{t("dash.noInsurance")}</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-ink-faint">
                {t("dash.policyYearEnds", { plan: data.insurance.planName, date: formatDate(data.insurance.policyYearEnd) })}
              </p>
              <ul className="mt-3 space-y-4">
                {data.insurance.persons.map((p) => (
                  <li key={p.name} className="space-y-1.5">
                    <p className="text-sm font-semibold">{p.name}</p>
                    {p.limitGroups.map((g) => (
                      <div key={g.id}>
                        <div className="flex items-baseline justify-between gap-3 text-xs text-ink-soft">
                          <span>{g.name}</span>
                          <span className="shrink-0 tabular-nums">
                            {formatRM(g.usedSen)} / {formatRM(g.limitSen)}
                          </span>
                        </div>
                        <StackBar paid={0} submitted={0} pending={g.usedSen} limit={g.limitSen} colour="bg-sky-500" />
                      </div>
                    ))}
                    {p.coInsurance && (
                      <p className="text-[11px] text-ink-faint">
                        {t("dash.coinsurance", { used: formatRM(p.coInsurance.usedSen), cap: formatRM(p.coInsurance.capSen) })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white">
              <ChannelIcon channel="tax" className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-ink">{data.tax ? t("dash.taxRelief", { ya: data.tax.ya }) : ""}</h3>
          </div>
          {data.tax && (
            <>
              <ul className="mt-4 space-y-4">
                {data.tax.pools
                  .filter((p) => p.usedSen > 0 || p.possibleSen > 0 || ["MEDICAL_SELF_FAMILY", "LIFESTYLE", "PARENT_CARE"].includes(p.poolCode))
                  .map((p) => (
                    <li key={p.poolCode}>
                      <div>
                        <p className="text-sm font-semibold leading-snug">{p.name}</p>
                        <div className="mt-1">
                          <ReliefRadarBar used={p.usedSen} possible={p.possibleSen} limit={p.limitSen} />
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-soft">
                          <span className="font-bold tabular-nums text-ink">{formatRM(p.usedSen)}</span>
                          <span className="tabular-nums">{t("dash.ofLimit", { limit: formatRM(p.limitSen) })}</span>
                          {p.possibleSen > 0 && (
                            <span className="tabular-nums text-violet-500" title={t("dash.possibleTitle")}>
                              {t("dash.possible", { amount: formatRM(p.possibleSen) })}
                            </span>
                          )}
                        </div>
                      </div>
                      <ul className="ml-3 mt-1.5 space-y-1 border-l-2 border-violet-100 pl-2">
                        {p.items
                          .filter((i) => i.usedSen > 0 || i.possibleSen > 0)
                          .map((i) => (
                            <li key={i.itemCode} className="text-[11px] text-ink-soft">
                              <p className="leading-snug">{i.name}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-semibold tabular-nums text-ink">{formatRM(i.usedSen)}</span>
                                {i.possibleSen > 0 && <span className="tabular-nums text-violet-500">{t("dash.possible", { amount: formatRM(i.possibleSen) })}</span>}
                                {i.subLimitSen != null && <span className="tabular-nums">{t("dash.cap", { amount: formatRM(i.subLimitSen) })}</span>}
                              </p>
                            </li>
                          ))}
                      </ul>
                    </li>
                  ))}
              </ul>
              <p className="mt-3 text-sm font-semibold text-violet-800">
                {t("dash.estSaved", { amount: formatRM(data.tax.estTaxSavedSen), rate: data.tax.marginalTaxRatePercent })}
              </p>
              <div className="mt-1">
                <Disclaimer text={data.tax.disclaimer} />
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

const CLAIM_TAB_STATUSES: ClaimStatus[] = ["pending", "submitted", "paid", "rejected"];

function ClaimsSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, error, refresh, setData } = useLoad(() => api.claims());
  const [tab, setTab] = useState<ClaimStatus>("pending");
  if (error) return <ErrorBanner message={error} onRetry={refresh} />;
  if (!data) return <SkeletonList />;

  const move = async (c: Claim, status: ClaimStatus) => {
    let rejectedReason: string | undefined;
    if (status === "rejected") {
      const reason = window.prompt(t("dash.whyRejected"));
      if (reason === null) return;
      rejectedReason = reason || undefined;
    }
    const before = data;
    setData(data.map((x) => (x.id === c.id ? { ...x, status } : x))); // optimistic
    try {
      await api.updateClaim(c.id, { status, rejectedReason });
      toast.success(t("dash.claimMarked", { status }));
      refresh();
    } catch (e) {
      setData(before); // roll back
      toast.error((e as Error).message);
    }
  };

  const list = data.filter((c) => c.status === tab);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{t("dash.claimsPipeline")}</h3>
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1" role="tablist">
          {CLAIM_TAB_STATUSES.map((tabStatus) => {
            const n = data.filter((c) => c.status === tabStatus).length;
            return (
              <button
                key={tabStatus}
                role="tab"
                aria-selected={tab === tabStatus}
                onClick={() => setTab(tabStatus)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === tabStatus ? "bg-brand-600 text-white shadow-pop" : "text-ink-soft hover:bg-white"}`}
              >
                {t(`status.${tabStatus}`)} {n > 0 ? `(${n})` : ""}
              </button>
            );
          })}
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState title={t("dash.noClaims", { status: t(`status.${tab}`) })} body={tab === "pending" ? t("dash.checkToCreate") : undefined} />
      ) : (
        <ul className="mt-3 divide-y divide-stone-100">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-ink-soft" title={c.channel}>
                <ChannelIcon channel={c.channel} className="h-4 w-4" />
              </span>
              <a href={`#/receipts/${c.receiptId}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{c.merchantName ?? `Receipt #${c.receiptId}`}</p>
                <p className="text-xs text-ink-faint">
                  {c.channel === "insurance" ? t("channel.insurance") : t("channel.company")} · {c.benefitName ?? c.benefitId ?? ""}
                  {c.memberName ? ` · ${c.memberName}` : ""}
                  {c.deadline && c.status === "pending" ? " · " + t("dash.by", { date: formatDate(c.deadline), days: daysLeftLabel(c.daysLeft) }) : ""}
                  {c.rejectedReason ? ` · ${c.rejectedReason}` : ""}
                </p>
              </a>
              <span className="text-sm font-bold tabular-nums">{formatRM(c.amountSen)}</span>
              <div className="flex gap-1.5">
                {c.status === "pending" && (
                  <>
                    <Button size="sm" onClick={() => move(c, "submitted")}>
                      {t("dash.markSubmitted")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => move(c, "cancelled")}>
                      {t("dash.cancel")}
                    </Button>
                  </>
                )}
                {c.status === "submitted" && (
                  <>
                    <Button size="sm" onClick={() => move(c, "paid")}>
                      {t("dash.markPaid")}
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => move(c, "rejected")}>
                      {t("dash.markRejected")}
                    </Button>
                  </>
                )}
                {c.status === "rejected" && (
                  <Button size="sm" variant="secondary" onClick={() => move(c, "pending")}>
                    Re-open
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReliefSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, refresh } = useLoad(() => api.reliefs(YEAR));
  if (!data || data.length === 0) return null;
  const move = async (r: ReliefRecord, status: "kept" | "filed") => {
    try {
      await api.updateRelief(r.id, status);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <section className="card p-5">
      <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{t("dash.reliefRecords")}</h3>
      <ul className="mt-3 divide-y divide-stone-100">
        {data
          .filter((r) => r.amountSen > 0)
          .map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                <ChannelIcon channel="tax" className="h-4 w-4" />
              </span>
              <a href={`#/receipts/${r.receiptId}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.merchantName ?? `Receipt #${r.receiptId}`}</p>
                <p className="text-xs text-ink-faint">
                  {r.itemCode} · {r.poolCode}
                </p>
              </a>
              <span className="text-sm font-bold tabular-nums text-violet-700">{formatRM(r.amountSen)}</span>
              <StatusChip status={r.status} />
              {r.status === "planned" && (
                <Button size="sm" variant="secondary" onClick={() => move(r, "kept")}>
                  Mark kept
                </Button>
              )}
              {r.status === "kept" && (
                <Button size="sm" variant="secondary" onClick={() => move(r, "filed")}>
                  Mark filed
                </Button>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}

function RecentReceipts() {
  const { t } = useTranslation();
  const { data } = useLoad(() => api.receipts());
  if (!data) return null;
  const recent = data.receipts.slice(0, 5);
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{t("dash.receiptHistory")}</h3>
        <a href="#/receipts" className="text-xs font-semibold text-brand-700 hover:underline">
          {t("dash.seeAll")}
        </a>
      </div>
      {recent.length === 0 ? (
        <EmptyState title={t("dash.noReceiptsYet")} body={t("dash.noReceiptsBody")} action={<Button onClick={() => navigate("/snap")}>{t("receiptsPage.snapReceipts")}</Button>} />
      ) : (
        <ul className="mt-3 divide-y divide-stone-100">
          {recent.map((r) => (
            <li key={r.id}>
              <a href={`#/receipts/${r.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-stone-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.merchantName ?? r.fileName ?? t("receiptsPage.receiptNo", { id: r.id })}</p>
                  <p className="text-xs text-ink-faint">
                    {formatDate(r.date)} · {r.memberName ?? "—"}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums">{formatRM(r.totalSen)}</span>
                <StatusChip status={r.status} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
