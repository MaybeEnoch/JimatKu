import type { BalanceRow } from "../api/client";

const channelTitle: Record<string, string> = {
  company: "Company benefits",
  insurance: "Insurance",
  tax: "Tax relief",
};

export default function BalanceBar({ row }: { row: BalanceRow }) {
  const pct = row.limit > 0 ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium text-slate-800">
          {row.category}
          {row.lhdn_section && <span className="ml-1 text-xs text-slate-400">({row.lhdn_section})</span>}
        </span>
        <span className="text-slate-500">
          RM{row.used} / RM{row.limit}
        </span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full bg-slate-400" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-0.5 flex justify-between text-xs text-slate-400">
        <span>RM{row.remaining} left</span>
        {row.deadline && <span>resets {row.deadline}</span>}
      </div>
    </div>
  );
}

export function BalanceSection({
  channel,
  rows,
}: {
  channel: string;
  rows: BalanceRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
        {channelTitle[channel] ?? channel}
      </h3>
      <div className="mt-3 space-y-4">
        {rows.map((row) => (
          <BalanceBar key={`${row.channel}-${row.category}`} row={row} />
        ))}
      </div>
    </section>
  );
}
