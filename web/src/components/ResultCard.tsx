import type { CheckResponse, ChannelResult } from "../api/client";

export type { ChannelResult };

const channelLabel: Record<string, string> = {
  company: "Company benefits",
  insurance: "Insurance",
  tax: "Tax relief",
};

const statusStyle: Record<string, { label: string; classes: string }> = {
  claimable: { label: "Claimable", classes: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  not_covered: { label: "Not covered", classes: "bg-rose-100 text-rose-800 border-rose-300" },
  not_eligible: { label: "Not eligible", classes: "bg-rose-100 text-rose-800 border-rose-300" },
  eligible: { label: "Eligible", classes: "bg-sky-100 text-sky-800 border-sky-300" },
  limit_reached: { label: "Limit reached", classes: "bg-amber-100 text-amber-800 border-amber-300" },
};

function ChannelCard({ result }: { result: ChannelResult }) {
  const style = statusStyle[result.status] ?? statusStyle.not_eligible;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-900">{channelLabel[result.channel]}</span>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.classes}`}>
          {style.label}
        </span>
      </div>
      {result.amount > 0 && (
        <p className="mt-2 text-2xl font-bold text-slate-900">RM{result.amount}</p>
      )}
      <p className="mt-1 text-sm text-slate-600">{result.reason}</p>
      <div className="mt-2 flex justify-between text-xs text-slate-500">
        <span>
          {result.remaining !== null && `RM${result.remaining} left after claim`}
        </span>
        {result.deadline && <span>Deadline: {result.deadline}</span>}
      </div>
    </div>
  );
}

export default function ResultCard({
  check,
}: {
  check: CheckResponse | { out_of_pocket: number; out_of_pocket_is_estimate: boolean; results: ChannelResult[] };
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-lg font-semibold text-slate-900">What you can claim</h2>
        <span className="text-sm text-slate-500">
          Out of pocket: <span className="font-semibold text-slate-900">RM{check.out_of_pocket}</span>
          {check.out_of_pocket_is_estimate && (
            <span className="ml-1 text-xs text-amber-600">(estimate — claims not yet submitted)</span>
          )}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {check.results.map((r) => (
          <ChannelCard key={r.channel} result={r} />
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Tax relief shown is an eligibility estimate, not a tax refund.
      </p>
    </div>
  );
}
