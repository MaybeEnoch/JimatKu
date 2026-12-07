/** Periods for the spending review. Dates are local "YYYY-MM-DD" strings. */
import { isoOf } from "./ledger";

export type Period = "day" | "week" | "month" | "3m" | "6m" | "year" | "custom";
export const PERIODS: Period[] = ["day", "week", "month", "3m", "6m", "year", "custom"];

const at = (d: Date, months: number) => new Date(d.getFullYear(), d.getMonth() + months, 1);

/** The first and last day of `period` around `anchor`. Weeks run Monday to Sunday; 3 and 6 months end with the anchor's month. */
export function rangeFor(period: Exclude<Period, "custom">, anchor: Date): { from: string; to: string } {
  const y = anchor.getFullYear();
  switch (period) {
    case "day":
      return { from: isoOf(anchor), to: isoOf(anchor) };
    case "week": {
      const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7));
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      return { from: isoOf(monday), to: isoOf(sunday) };
    }
    case "month":
      return { from: isoOf(at(anchor, 0)), to: isoOf(new Date(y, anchor.getMonth() + 1, 0)) };
    case "3m":
      return { from: isoOf(at(anchor, -2)), to: isoOf(new Date(y, anchor.getMonth() + 1, 0)) };
    case "6m":
      return { from: isoOf(at(anchor, -5)), to: isoOf(new Date(y, anchor.getMonth() + 1, 0)) };
    case "year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

/** Move the anchor one period back (-1) or forward (+1). */
export function shiftAnchor(period: Exclude<Period, "custom">, anchor: Date, dir: -1 | 1): Date {
  const d = new Date(anchor);
  switch (period) {
    case "day":
      d.setDate(d.getDate() + dir);
      return d;
    case "week":
      d.setDate(d.getDate() + 7 * dir);
      return d;
    case "month":
      return clampMonth(anchor, dir);
    case "3m":
      return clampMonth(anchor, 3 * dir);
    case "6m":
      return clampMonth(anchor, 6 * dir);
    case "year":
      return new Date(anchor.getFullYear() + dir, anchor.getMonth(), Math.min(anchor.getDate(), 28));
  }
}

/** Add months without spilling into the next one (31 Jan + 1 month = 28 Feb, not 3 Mar). */
function clampMonth(anchor: Date, months: number): Date {
  const first = new Date(anchor.getFullYear(), anchor.getMonth() + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(anchor.getDate(), last));
}

/** "December 2026", "2026", "7 Dec 2026", "Oct 2026 – Dec 2026" or "1 Oct 2026 – 5 Oct 2026" in the given language. */
export function periodLabel(period: Period, range: { from: string; to: string }, lang: string): string {
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  if (period === "day") return from.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (period === "month") return from.toLocaleDateString(lang, { month: "long", year: "numeric" });
  if (period === "year") return String(from.getFullYear());
  // 3 and 6 months always cover whole months, so the days add nothing.
  const o: Intl.DateTimeFormatOptions = { day: period === "3m" || period === "6m" ? undefined : "numeric", month: "short", year: "numeric" };
  return `${from.toLocaleDateString(lang, o)} – ${to.toLocaleDateString(lang, o)}`;
}
