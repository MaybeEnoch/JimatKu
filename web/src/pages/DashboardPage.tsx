import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Claim, ClaimStatus, CompanyBalanceRow, ReliefRecord, Reminder } from "../api/types";
import { AlertIcon, BriefcaseIcon, ChannelIcon, CheckIcon, ClockIcon, ReceiptIcon, ShieldIcon, WalletIcon, XIcon } from "../components/Icons";
import { Button, CountUpRM, Disclaimer, EmptyState, ErrorBanner, SkeletonCard, SkeletonList, StatusChip, useToast } from "../components/ui";
import { useLoad } from "../lib/appState";
import { daysLeftLabel, formatDate, formatRM } from "../lib/format";
import { navigate } from "../lib/router";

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
    { label: "Left to claim", sen: data.pendingClaimsSen, tone: "brand", icon: <WalletIcon className="h-5 w-5" /> },
    { label: "Received so far", sen: data.receivedSen, tone: "emerald", icon: <CheckIcon className="h-5 w-5" /> },
    { label: "Est. tax saved", sen: data.estTaxSavedSen, tone: "violet", icon: <ChannelIcon channel="tax" className="h-5 w-5" /> },
    { label: "Insurance pays", sen: data.insurancePaysSen, tone: "sky", icon: <ShieldIcon className="h-5 w-5" /> },
    { label: "Company pays", sen: data.companyPaysSen, tone: "emerald", icon: <BriefcaseIcon className="h-5 w-5" /> },
    { label: `Tax relief YA${data.year}`, sen: data.reliefSen, tone: "violet", icon: <ReceiptIcon className="h-5 w-5" /> },
  ] as const;
  return (
    <section>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t, i) => (
          <StatTile key={t.label} label={t.label} sen={t.sen} tone={t.tone} icon={t.icon} delay={i * 0.05} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <Disclaimer text="Tax relief lowers your taxable income; it is not cash back. Figures are estimates." />
        <p className="text-xs text-ink-faint">
          {data.receiptsCount} receipt{data.receiptsCount === 1 ? "" : "s"} · you paid {formatRM(data.outOfPocketSen)} yourself
          {data.missingReceiptsCount > 0 && (
            <a href="#/receipts?missing=1" className="ml-2 font-semibold text-violet-700">
              {data.missingReceiptsCount} possible relief {data.missingReceiptsCount === 1 ? "entry needs" : "entries need"} a receipt
            </a>
          )}
          {data.needsReviewCount > 0 && (
            <a href="#/receipts" className="ml-2 font-semibold text-amber-700">
              {data.needsReviewCount} need review
            </a>
          )}
          <a href="#/statement" className="ml-2 font-semibold text-brand-700">
            Monthly statement & budgets →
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
  return (
    <section className="space-y-2">
      <AnimatePresence initial={false}>
        {list.slice(0, showAll ? list.length : 3).map((r) => (
          <motion.div key={r.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-4 ${SEVERITY[r.severity].box}`}>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${SEVERITY[r.severity].icon}`}>
              {r.severity === "info" ? <ClockIcon className="h-5 w-5" /> : <AlertIcon className="h-5 w-5" />}
            </span>
            <div className="min-w-[12rem] flex-1">
              <p className="text-sm font-bold">{r.title}</p>
              <p className="mt-0.5 text-sm leading-snug opacity-80">{r.detail}</p>
            </div>
            <span className="sr-only">Severity: {r.severity}</span>
            <Button size="sm" variant="secondary" onClick={() => (window.location.hash = r.action.href.replace(/^#?/, "#"))}>
              {r.action.label}
            </Button>
            <button type="button" onClick={() => dismiss(r)} className="rounded-lg p-1 opacity-60 hover:opacity-100" aria-label="Dismiss reminder">
              <XIcon className="h-4 w-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
      {list.length > 3 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full text-center text-xs font-semibold text-brand-700 hover:underline">
          {showAll ? "Show fewer" : `Show ${list.length - 3} more reminder${list.length - 3 === 1 ? "" : "s"}`}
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

function scopeLabel(b: CompanyBalanceRow): string {
  if (b.scope === "family") return "Family";
  if (b.scope === "employee") return "You";
  return b.memberName ?? "Per person";
}

function BalancesSection() {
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
            <h3 className="text-sm font-bold text-ink">Company benefits</h3>
          </div>
          <ul className="mt-4 space-y-4">
            {company.map((b) => (
              <li key={`${b.benefitId}-${b.memberId ?? "all"}`}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold">
                    {b.name} <span className="text-xs font-normal text-ink-faint">· {scopeLabel(b)}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-soft">
                    {b.limitSen == null ? `${formatRM(b.usedSen)} used` : b.remainingSen == null ? `${formatRM(b.limitSen)} each` : `${formatRM(b.remainingSen)} left`}
                  </span>
                </div>
                <div className="mt-1">
                  <StackBar paid={b.paidSen} submitted={b.submittedSen} pending={b.pendingSen} limit={b.limitSen} colour="bg-emerald-500" />
                </div>
              </li>
            ))}
          </ul>
          {data.company[0] && <p className="mt-3 text-[11px] text-ink-faint">Resets after {formatDate(data.company[0].periodEnd)} · solid = paid, lighter = submitted / pending</p>}
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
              <ShieldIcon className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-ink">Insurance</h3>
          </div>
          {!data.insurance ? (
            <p className="mt-3 text-sm text-ink-faint">No insurance policy set up.</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-ink-faint">
                {data.insurance.planName} · policy year ends {formatDate(data.insurance.policyYearEnd)}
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
                        Co-insurance paid {formatRM(p.coInsurance.usedSen)} of the {formatRM(p.coInsurance.capSen)} cap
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
            <h3 className="text-sm font-bold text-ink">Tax relief {data.tax ? `YA${data.tax.ya}` : ""}</h3>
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
                          <span className="tabular-nums">of {formatRM(p.limitSen)} limit</span>
                          {p.possibleSen > 0 && (
                            <span className="tabular-nums text-violet-500" title="Possible relief, waiting for a receipt">
                              +{formatRM(p.possibleSen)} possible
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
                                {i.possibleSen > 0 && <span className="tabular-nums text-violet-500">+{formatRM(i.possibleSen)} possible</span>}
                                {i.subLimitSen != null && <span className="tabular-nums">/ {formatRM(i.subLimitSen)} cap</span>}
                              </p>
                            </li>
                          ))}
                      </ul>
                    </li>
                  ))}
              </ul>
              <p className="mt-3 text-sm font-semibold text-violet-800">
                Est. tax saved {formatRM(data.tax.estTaxSavedSen)} at {data.tax.marginalTaxRatePercent}%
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

const CLAIM_TABS: { status: ClaimStatus; label: string }[] = [
  { status: "pending", label: "Pending" },
  { status: "submitted", label: "Submitted" },
  { status: "paid", label: "Paid" },
  { status: "rejected", label: "Rejected" },
];

function ClaimsSection() {
  const toast = useToast();
  const { data, error, refresh, setData } = useLoad(() => api.claims());
  const [tab, setTab] = useState<ClaimStatus>("pending");
  if (error) return <ErrorBanner message={error} onRetry={refresh} />;
  if (!data) return <SkeletonList />;

  const move = async (c: Claim, status: ClaimStatus) => {
    let rejectedReason: string | undefined;
    if (status === "rejected") {
      const reason = window.prompt("Why was the claim rejected?");
      if (reason === null) return;
      rejectedReason = reason || undefined;
    }
    const before = data;
    setData(data.map((x) => (x.id === c.id ? { ...x, status } : x))); // optimistic
    try {
      await api.updateClaim(c.id, { status, rejectedReason });
      toast.success(`Claim marked ${status}`);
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
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Claims pipeline</h3>
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1" role="tablist">
          {CLAIM_TABS.map((t) => {
            const n = data.filter((c) => c.status === t.status).length;
            return (
              <button
                key={t.status}
                role="tab"
                aria-selected={tab === t.status}
                onClick={() => setTab(t.status)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === t.status ? "bg-brand-600 text-white shadow-pop" : "text-ink-soft hover:bg-white"}`}
              >
                {t.label} {n > 0 ? `(${n})` : ""}
              </button>
            );
          })}
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState title={`No ${tab} claims`} body={tab === "pending" ? "Check a receipt to create claims." : undefined} />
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
                  {c.channel === "insurance" ? "Insurance" : "Company"} · {c.benefitName ?? c.benefitId ?? ""}
                  {c.memberName ? ` · ${c.memberName}` : ""}
                  {c.deadline && c.status === "pending" ? ` · by ${formatDate(c.deadline)} (${daysLeftLabel(c.daysLeft)})` : ""}
                  {c.rejectedReason ? ` · ${c.rejectedReason}` : ""}
                </p>
              </a>
              <span className="text-sm font-bold tabular-nums">{formatRM(c.amountSen)}</span>
              <div className="flex gap-1.5">
                {c.status === "pending" && (
                  <>
                    <Button size="sm" onClick={() => move(c, "submitted")}>
                      Mark submitted
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => move(c, "cancelled")}>
                      Cancel
                    </Button>
                  </>
                )}
                {c.status === "submitted" && (
                  <>
                    <Button size="sm" onClick={() => move(c, "paid")}>
                      Mark paid
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => move(c, "rejected")}>
                      Mark rejected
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
      <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Tax relief records</h3>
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
  const { data } = useLoad(() => api.receipts());
  if (!data) return null;
  const recent = data.receipts.slice(0, 5);
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Receipt history</h3>
        <a href="#/receipts" className="text-xs font-semibold text-brand-700 hover:underline">
          See all
        </a>
      </div>
      {recent.length === 0 ? (
        <EmptyState title="No receipts yet" body="Snap a receipt or try the examples to see your money back." action={<Button onClick={() => navigate("/snap")}>Snap receipts</Button>} />
      ) : (
        <ul className="mt-3 divide-y divide-stone-100">
          {recent.map((r) => (
            <li key={r.id}>
              <a href={`#/receipts/${r.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-stone-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.merchantName ?? r.fileName ?? `Receipt #${r.id}`}</p>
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
