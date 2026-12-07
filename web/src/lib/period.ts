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

/** "December 2026" or "2026" in the given language. */
export function periodLabel(period: "month" | "year", anchor: Date, lang: string): string {
  return period === "year" ? String(anchor.getFullYear()) : anchor.toLocaleDateString(lang, { month: "long", year: "numeric" });
}

/** Keep month/year selections at or before the period of `today`. */
export function clampToCurrentPeriod(period: "month" | "year", anchor: Date, today = new Date()): Date {
  return rangeFor(period, anchor).from > rangeFor(period, today).from ? today : anchor;
}
