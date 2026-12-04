import type { CheckResponse, ChannelResult } from "../api/client";
import { channelTheme, statusPill } from "./ui";
import { ChannelIcon, CheckIcon, ClockIcon, WalletIcon, XIcon } from "./Icons";
import { channelMeta, rm } from "../lib/format";

function ChannelCard({ result }: { result: ChannelResult }) {
  const theme = channelTheme[result.channel];
  const pill = statusPill[result.status] ?? statusPill.not_eligible;
  const meta = channelMeta[result.channel];

  return (
    <div className={`card flex flex-col p-5 ring-1 ring-inset ${theme.border} ${theme.soft}`}>
      <div className="flex items-center justify-between">
        <div className={`flex items-center gap-2.5 ${theme.text}`}>
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${theme.bg} text-white`}
          >
            <ChannelIcon channel={meta.icon} className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight">{meta.label}</p>
            <p className="text-[11px] font-medium text-ink-faint">{meta.short} channel</p>
          </div>
        </div>
        <span className="chip bg-white/90 text-ink">{pill.label}</span>
      </div>

      {result.amount > 0 && (
        <p className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
          {rm(result.amount)}
        </p>
      )}

      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{result.reason}</p>

      <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs font-medium text-ink-faint">
        <span>
          {result.remaining !== null && `${rm(result.remaining)} left after claim`}
        </span>
        {result.deadline && (
          <span className="flex items-center gap-1">
            <ClockIcon className="h-3.5 w-3.5" /> {result.deadline}
          </span>
        )}
      </div>
    </div>
  );
}

export default function ResultCard({ check }: { check: CheckResponse }) {
  const totalClaimable = check.results
    .filter((r) => r.status === "claimable" || r.status === "eligible")
    .reduce((sum, r) => sum + r.amount, 0);

  return (
    <div className="space-y-4">
      {/* Out-of-pocket banner */}
      <div
        className={`overflow-hidden rounded-2xl p-5 text-white shadow-pop ${
          check.out_of_pocket === 0 ? "bg-gradient-to-r from-brand-600 to-brand-500" : "bg-ink"
        }`}
      >
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
            {check.out_of_pocket === 0 ? (
              <CheckIcon className="h-6 w-6" />
            ) : (
              <WalletIcon className="h-6 w-6" />
            )}
          </span>
          <div className="min-w-0">
            {check.out_of_pocket === 0 ? (
              <>
                <p className="text-2xl font-extrabold tracking-tight">Fully covered!</p>
                <p className="text-sm text-white/80">
                  You can claim back all {rm(totalClaimable)} across your channels.
                </p>
              </>
            ) : (
              <>
                <p className="text-2xl font-extrabold tracking-tight">
                  {rm(check.out_of_pocket)} out of pocket
                  {check.out_of_pocket_is_estimate && (
                    <span className="ml-2 align-middle text-xs font-semibold text-white/70">
                      (est.)
                    </span>
                  )}
                </p>
                <p className="text-sm text-white/80">
                  {rm(totalClaimable)} claimable across your channels.
                  {check.out_of_pocket_is_estimate &&
                    " Final amount once pending claims are paid."}
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <div>
        <h2 className="mb-3 px-1 text-xs font-bold uppercase tracking-widest text-ink-faint">
          Channel by channel
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {check.results.map((r) => (
            <ChannelCard key={r.channel} result={r} />
          ))}
        </div>
      </div>

      <p className="flex items-center justify-center gap-1.5 px-4 text-center text-xs font-medium text-ink-faint">
        <XIcon className="h-3 w-3" /> Channels pay independently — submit each claim separately.
      </p>
    </div>
  );
}
