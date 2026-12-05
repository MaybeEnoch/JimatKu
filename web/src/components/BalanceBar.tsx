import type { BalanceRow } from "../api/client";
import { channelTheme } from "./ui";
import { ChannelIcon } from "./Icons";
import { channelMeta, rm } from "../lib/format";

const channelTitle: Record<string, string> = {
  company: "Company benefits",
  insurance: "Insurance",
  tax: "Tax relief",
};

/** Tax rows are shared relief groups (e.g. medical+dental under one cap);
 * company/insurance rows are single categories. */
export function balanceRowLabel(row: BalanceRow): string {
  if (row.group && row.categories && row.categories.length > 0) {
    return row.categories.join(" + ");
  }
  return row.category ?? row.group ?? "";
}

export default function BalanceBar({ row, channel }: { row: BalanceRow; channel: string }) {
  const theme = channelTheme[channel as keyof typeof channelTheme];
  const pct = row.limit > 0 ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="text-sm font-semibold capitalize text-ink">
          {balanceRowLabel(row)}
          {row.lhdn_section && (
            <span className="ml-1.5 text-[11px] font-medium text-ink-faint">
              {row.lhdn_section}
            </span>
          )}
        </span>
        <span className="text-xs font-medium text-ink-soft">
          {rm(row.used)} / {rm(row.limit)}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-stone-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${theme?.bar ?? "bg-stone-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-medium text-ink-faint">
        <span>{rm(row.remaining)} left</span>
        {row.deadline && <span>resets {row.deadline}</span>}
      </div>
    </div>
  );
}

export function BalanceSection({ channel, rows }: { channel: string; rows: BalanceRow[] }) {
  if (rows.length === 0) return null;
  const theme = channelTheme[channel as keyof typeof channelTheme];
  const meta = channelMeta[channel as keyof typeof channelMeta];
  return (
    <section className="card p-5">
      <div className="flex items-center gap-2.5">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            theme ? `${theme.bg} text-white` : "bg-stone-200 text-ink-soft"
          }`}
        >
          {meta ? <ChannelIcon channel={meta.icon} className="h-4 w-4" /> : null}
        </span>
        <h3 className="text-sm font-bold text-ink">{channelTitle[channel] ?? channel}</h3>
      </div>
      <div className="mt-4 space-y-4">
        {rows.map((row) => (
          <BalanceBar
            key={`${row.channel}-${row.group ?? row.category}`}
            row={row}
            channel={channel}
          />
        ))}
      </div>
    </section>
  );
}
