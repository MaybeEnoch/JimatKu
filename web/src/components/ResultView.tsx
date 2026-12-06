/**
 * Result mode of a checked receipt: money waterfall, tax relief card, the three channel
 * cards, the line-item breakdown and next steps. Rendered from the saved currentCheck only.
 */
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PolicyDocument } from "../api/client";
import type { ChannelOutcome, CheckResult, ClaimSummary, ReliefRecordSummary, TaxOutcome } from "../api/types";
import type { SourceCitation } from "../api/policyTypes";
import { daysLeftLabel, formatDate, formatRM } from "../lib/format";
import { waterfallSegments } from "../lib/waterfall";
import { ChannelIcon, CheckIcon, ChevronDownIcon, ExternalIcon, WalletIcon } from "./Icons";
import { Button, CountUpRM, Disclaimer, ProgressBar, StatusChip, channelTheme } from "./ui";

const SEGMENT_STYLE = {
  insurance: { bar: "bg-sky-500", text: "text-sky-700" },
  company: { bar: "bg-emerald-500", text: "text-emerald-700" },
  you: { bar: "bg-slate-400", text: "text-slate-700" },
} as const;

/** The team's headline banner: fully covered, or how much is left for you to pay. */
export function CoverageBanner({ result }: { result: CheckResult }) {
  const claimable = result.insurancePaysSen + result.companyPaysSen;
  const covered = result.outOfPocketSen === 0 && result.totalSen > 0;
  return (
    <div className={`overflow-hidden rounded-2xl p-5 text-white shadow-pop ${covered ? "bg-gradient-to-r from-brand-600 to-brand-500" : "bg-ink"}`}>
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
          {covered ? <CheckIcon className="h-6 w-6" /> : <WalletIcon className="h-6 w-6" />}
        </span>
        <div className="min-w-0">
          {covered ? (
            <>
              <p className="text-2xl font-extrabold tracking-tight">Fully covered!</p>
              <p className="text-sm text-white/80">You can claim back all {formatRM(claimable)}.</p>
            </>
          ) : (
            <>
              <p className="text-2xl font-extrabold tracking-tight">
                <CountUpRM sen={result.outOfPocketSen} /> out of pocket
              </p>
              <p className="text-sm text-white/80">
                {formatRM(claimable)} claimable
                {result.reliefSen > 0 ? `, plus ${formatRM(result.reliefSen)} tax relief (about ${formatRM(result.estTaxSavedSen)} less tax)` : ""}.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function Waterfall({ result }: { result: CheckResult }) {
  const reduce = useReducedMotion();
  const { t } = useTranslation();
  const segments = waterfallSegments(result);
  const total = Math.max(1, result.totalSen);
  const segLabel = (s: { key: "insurance" | "company" | "you" }) =>
    s.key === "insurance" ? t("channel.insurance") : s.key === "company" ? t("channel.company") : t("channel.you");
  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-bold uppercase tracking-widest text-ink-faint">{t("result.total")}</p>
        <p className="text-2xl font-extrabold tabular-nums">{formatRM(result.totalSen)}</p>
      </div>
      <div className="mt-4 flex h-12 w-full overflow-hidden rounded-2xl bg-stone-100" role="img" aria-label={segments.map((s) => `${segLabel(s)} ${formatRM(s.amountSen)}`).join(", ")}>
        {segments.map((s, i) =>
          s.amountSen > 0 ? (
            <motion.div
              key={s.key}
              className={`${SEGMENT_STYLE[s.key].bar} h-full first:rounded-l-2xl last:rounded-r-2xl`}
              initial={reduce ? false : { width: 0 }}
              animate={{ width: `${(s.amountSen / total) * 100}%` }}
              transition={{ duration: 0.6, delay: reduce ? 0 : i * 0.55, ease: "easeOut" }}
            />
          ) : null
        )}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {segments.map((s, i) => (
          <motion.div key={s.key} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduce ? 0 : i * 0.55 }}>
            <p className={`text-xs font-semibold ${SEGMENT_STYLE[s.key].text}`}>
              {i + 1 < segments.length ? `${i + 1}. ` : ""}
              {segLabel(s)}
            </p>
            <p className={`text-lg font-extrabold tabular-nums sm:text-xl ${SEGMENT_STYLE[s.key].text}`}>
              <CountUpRM sen={s.amountSen} />
            </p>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

export function TaxCard({ tax, ratePercent }: { tax: TaxOutcome; ratePercent: number | null }) {
  const item = tax.items[0];
  return (
    <div className="card bg-violet-50 p-5 ring-1 ring-inset ring-violet-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 text-violet-700">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-white">
            <ChannelIcon channel="tax" className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight">LHDN tax relief</p>
            <p className="text-[11px] font-medium text-ink-faint">e-Filing YA2026</p>
          </div>
        </div>
        <StatusChip status={tax.status} />
      </div>
      <p className="mt-3 text-2xl font-extrabold text-violet-800 tabular-nums">
        Tax relief <CountUpRM sen={tax.reliefSen} />
      </p>
      <p className="text-sm text-violet-700">
        Estimated tax saved <strong>{formatRM(tax.estTaxSavedSen)}</strong>
        {ratePercent != null ? ` at your ${ratePercent}% rate` : ""}
      </p>
      <p className="mt-2 text-sm text-ink-soft">{tax.reason}</p>
      {tax.items.map((it) => (
        <div key={it.itemCode} className="mt-3 space-y-2 rounded-xl bg-white/70 p-3">
          <p className="text-sm font-semibold text-ink">
            {it.itemName} <span className="font-normal text-ink-faint">· inside {it.poolName}</span>
          </p>
          {it.subRemainingAfterSen != null && (
            <div>
              <p className="text-xs text-ink-soft">Sub-limit left after this: {formatRM(it.subRemainingAfterSen)}</p>
            </div>
          )}
          <p className="text-xs text-ink-soft">Pool left after this: {formatRM(it.poolRemainingAfterSen)}</p>
        </div>
      ))}
      {!item && tax.status === "eligible" && null}
      {tax.expenseDeadline && <p className="mt-3 text-xs font-semibold text-violet-700">Spend by {formatDate(tax.expenseDeadline)} counts for this year of assessment.</p>}
      {tax.filingNote && <p className="mt-1 text-xs text-ink-soft">{tax.filingNote}</p>}
      <div className="mt-3">
        <Disclaimer text={tax.disclaimer} />
      </div>
    </div>
  );
}

function CitationChip({ c, documents }: { c: SourceCitation; documents: PolicyDocument[] }) {
  const doc = documents.find((d) => d.id === c.documentId) ?? documents.find((d) => d.fileName === c.fileName);
  const label = `${doc?.title ?? c.fileName}${c.page ? `, p${c.page}` : ""}`;
  const href = doc ? `${doc.fileUrl}${c.page ? `#page=${c.page}` : ""}` : undefined;
  const cls = "chip max-w-full bg-stone-100 text-ink-soft hover:bg-stone-200";
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" title={`"${c.quote}"`} className={cls}>
      <span className="truncate">{label}</span> <ExternalIcon className="h-3 w-3" />
    </a>
  ) : (
    <span className={cls} title={`"${c.quote}"`}>
      <span className="truncate">{label}</span>
    </span>
  );
}

/** One chip per document page; the engine cites the same clause once per line item. */
function uniqueCitations(list: SourceCitation[]): SourceCitation[] {
  const seen = new Set<string>();
  return list.filter((c) => {
    const k = `${c.documentId}|${c.page ?? ""}|${c.quote}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function ChannelCard({ channel, outcome, documents }: { channel: "insurance" | "company"; outcome: ChannelOutcome; documents: PolicyDocument[] }) {
  const theme = channelTheme[channel];
  return (
    <div className={`card flex min-w-0 flex-col gap-2 p-5 ring-1 ring-inset ${theme.border} ${theme.soft}`}>
      <div className="flex items-center justify-between gap-2">
        <div className={`flex items-center gap-2.5 ${theme.text}`}>
          <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${theme.bg} text-white`}>
            <ChannelIcon channel={channel} className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight">{channel === "insurance" ? "Insurance" : "Company benefits"}</p>
            <p className="text-[11px] font-medium text-ink-faint">{channel === "insurance" ? "Medical card" : "HR claim"}</p>
          </div>
        </div>
        <StatusChip status={outcome.status} />
      </div>
      <p className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums text-ink">{formatRM(outcome.amountSen)}</p>
      {outcome.benefitName && <p className="text-xs font-semibold text-ink-soft">{outcome.benefitName}</p>}
      <p className="text-sm text-ink-soft">{outcome.reason}</p>
      {outcome.deadline && (outcome.amountSen > 0 || outcome.status === "deadline_passed") && (
        <p className="text-xs font-semibold text-ink">
          Submit by {formatDate(outcome.deadline)}
          {outcome.daysLeft != null && <span className={outcome.daysLeft < 0 ? "text-rose-600" : "text-ink-faint"}> · {daysLeftLabel(outcome.daysLeft)}</span>}
        </p>
      )}
      {outcome.remainingAfterSen != null && outcome.limitSen != null && (
        <div className="space-y-1">
          <ProgressBar value={outcome.limitSen - outcome.remainingAfterSen} max={outcome.limitSen} className={theme.bar} />
          <p className="text-[11px] text-ink-faint">
            {formatRM(outcome.remainingAfterSen)} left of {formatRM(outcome.limitSen)} after this claim
          </p>
        </div>
      )}
      {outcome.perBenefit && outcome.perBenefit.length > 1 && (
        <ul className="space-y-1 rounded-xl bg-stone-50 p-2 text-xs">
          {outcome.perBenefit.map((b) => (
            <li key={b.benefitId} className="flex justify-between">
              <span>{b.benefitName}</span>
              <span className="font-semibold tabular-nums">{formatRM(b.amountSen)}</span>
            </li>
          ))}
        </ul>
      )}
      {outcome.breakdown && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-xl bg-sky-50/60 p-2 text-[11px]">
          <dt className="text-ink-soft">Eligible</dt>
          <dd className="text-right font-semibold tabular-nums">{formatRM(outcome.breakdown.eligibleSen)}</dd>
          <dt className="text-ink-soft">Not covered</dt>
          <dd className="text-right tabular-nums">{formatRM(outcome.breakdown.notCoveredSen)}</dd>
          <dt className="text-ink-soft">Over room limit</dt>
          <dd className="text-right tabular-nums">{formatRM(outcome.breakdown.excessSen)}</dd>
          <dt className="text-ink-soft">Co-payment</dt>
          <dd className="text-right tabular-nums">{formatRM(outcome.breakdown.copaySen)}</dd>
          <dt className="text-ink-soft">Co-insurance</dt>
          <dd className="text-right tabular-nums">{formatRM(outcome.breakdown.coInsuranceSen)}</dd>
        </dl>
      )}
      {outcome.citations.length > 0 && (
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          {uniqueCitations(outcome.citations).slice(0, 4).map((c, i) => (
            <CitationChip key={i} c={c} documents={documents} />
          ))}
        </div>
      )}
    </div>
  );
}

export function LineItemBreakdown({ result }: { result: CheckResult }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-3 text-left font-bold" aria-expanded={open}>
        Line-item breakdown ({result.lineItems.length})
        <ChevronDownIcon className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-stone-100">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-stone-50 text-left text-xs text-ink-faint">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right text-sky-700">Insurance</th>
                <th className="px-3 py-2 text-right text-emerald-700">Company</th>
                <th className="px-3 py-2 text-right">Net</th>
                <th className="px-3 py-2 text-right text-violet-700">Relief</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {result.lineItems.map((li) => (
                <tr key={li.lineItemId} className="align-top">
                  <td className="px-3 py-2">
                    <p className="font-medium">{li.description}</p>
                    <p className="text-[11px] text-ink-faint">{li.expenseType.replace(/_/g, " ")}</p>
                    {li.notes.map((n, i) => (
                      <p key={i} className="text-[11px] text-amber-700">
                        {n}
                      </p>
                    ))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatRM(li.amountSen)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatRM(li.insuranceSen)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatRM(li.companySen)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatRM(li.netSen)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatRM(li.reliefSen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function NextSteps({
  claims,
  reliefs,
  claimsEmail,
  insuranceChannels,
  onClaim,
  onRelief,
  busy,
}: {
  claims: ClaimSummary[];
  reliefs: ReliefRecordSummary[];
  claimsEmail: string | null;
  insuranceChannels: string[];
  onClaim: (id: number, status: "submitted" | "paid") => void;
  onRelief: (id: number, status: "kept" | "filed") => void;
  busy: number | null;
}) {
  const active = claims.filter((c) => c.status !== "cancelled");
  const liveReliefs = reliefs.filter((r) => r.status !== "cancelled" && r.amountSen > 0);
  if (active.length === 0 && liveReliefs.length === 0) return null;
  return (
    <div className="card p-4">
      <h3 className="font-bold">Next steps</h3>
      <ul className="mt-3 space-y-3">
        {active.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${c.channel === "insurance" ? "bg-sky-500" : "bg-emerald-500"}`} />
            <p className="min-w-0 flex-1 text-sm">
              {c.channel === "company" ? (
                <>
                  Claim <strong>{formatRM(c.amountSen)}</strong> from HR{claimsEmail ? ` (${claimsEmail})` : ""}
                  {c.deadline ? ` by ${formatDate(c.deadline)}` : ""}
                </>
              ) : (
                <>
                  Claim <strong>{formatRM(c.amountSen)}</strong> from your insurer{insuranceChannels.length ? ` (${insuranceChannels.join(" or ")})` : ""}
                  {c.deadline ? ` by ${formatDate(c.deadline)}` : ""}
                </>
              )}
            </p>
            <StatusChip status={c.status} />
            {c.status === "pending" && (
              <Button size="sm" onClick={() => onClaim(c.id, "submitted")} busy={busy === c.id}>
                Mark as submitted
              </Button>
            )}
            {c.status === "submitted" && (
              <Button size="sm" variant="secondary" onClick={() => onClaim(c.id, "paid")} busy={busy === c.id}>
                Mark paid
              </Button>
            )}
          </li>
        ))}
        {liveReliefs.map((r) => (
          <li key={`r${r.id}`} className="flex flex-wrap items-center gap-3">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-violet-500" />
            <p className="min-w-0 flex-1 text-sm">
              Keep this receipt for LHDN e-Filing (YA{r.ya}): <strong>{formatRM(r.amountSen)}</strong> relief
            </p>
            <StatusChip status={r.status} />
            {r.status === "planned" && (
              <Button size="sm" variant="secondary" onClick={() => onRelief(r.id, "kept")} busy={busy === -r.id}>
                Mark kept
              </Button>
            )}
            {r.status === "kept" && (
              <Button size="sm" variant="secondary" onClick={() => onRelief(r.id, "filed")} busy={busy === -r.id}>
                Mark filed
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
