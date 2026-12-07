import { describe, expect, it } from "vitest";
import { clampToCurrentPeriod, periodLabel, rangeFor, shiftAnchor } from "./period";

const d = (s: string) => {
  const [y, m, day] = s.split("-").map(Number);
  return new Date(y, m - 1, day);
};

describe("rangeFor", () => {
  it("month", () => expect(rangeFor("month", d("2026-12-06"))).toEqual({ from: "2026-12-01", to: "2026-12-31" }));
  it("February in a leap year", () => expect(rangeFor("month", d("2028-02-10"))).toEqual({ from: "2028-02-01", to: "2028-02-29" }));
  it("week runs Monday to Sunday", () => {
    expect(rangeFor("week", d("2026-12-06"))).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // a Sunday
    expect(rangeFor("week", d("2026-12-07"))).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });
  it("3 and 6 months end with the anchor's month, across a year boundary", () => {
    expect(rangeFor("3m", d("2026-01-15"))).toEqual({ from: "2025-11-01", to: "2026-01-31" });
    expect(rangeFor("6m", d("2026-12-06"))).toEqual({ from: "2026-07-01", to: "2026-12-31" });
  });
  it("year and day", () => {
    expect(rangeFor("year", d("2026-06-01"))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(rangeFor("day", d("2026-06-01"))).toEqual({ from: "2026-06-01", to: "2026-06-01" });
  });
});

describe("shiftAnchor", () => {
  it("does not skip a short month", () => {
    const next = shiftAnchor("month", d("2026-01-31"), 1);
    expect(rangeFor("month", next)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("steps a quarter back", () => expect(rangeFor("3m", shiftAnchor("3m", d("2026-12-06"), -1))).toEqual({ from: "2026-07-01", to: "2026-09-30" }));
  it("steps by day, week and year", () => {
    expect(shiftAnchor("day", d("2026-12-31"), 1).getFullYear()).toBe(2027);
    expect(rangeFor("week", shiftAnchor("week", d("2026-12-07"), -1)).from).toBe("2026-11-30");
    expect(rangeFor("year", shiftAnchor("year", d("2026-12-06"), -1)).from).toBe("2025-01-01");
  });
});

describe("periodLabel", () => {
  it("names a month and a year", () => {
    expect(periodLabel("month", d("2026-12-07"), "en-GB")).toBe("December 2026");
    expect(periodLabel("year", d("2026-12-07"), "en-GB")).toBe("2026");
  });
});

describe("clampToCurrentPeriod", () => {
  const today = d("2026-07-07");
  it("blocks future months and years, including December to January", () => {
    expect(clampToCurrentPeriod("month", d("2026-08-01"), today)).toBe(today);
    expect(clampToCurrentPeriod("year", d("2027-01-01"), today)).toBe(today);
    const december = d("2026-12-07");
    expect(clampToCurrentPeriod("month", shiftAnchor("month", december, 1), december)).toBe(december);
  });
  it("allows past periods and the whole current period", () => {
    for (const [period, date] of [["month", "2026-06-30"], ["month", "2026-07-31"], ["year", "2025-12-31"], ["year", "2026-12-31"]] as const) {
      const anchor = d(date);
      expect(clampToCurrentPeriod(period, anchor, today)).toBe(anchor);
    }
  });
  it("clamps a later month when switching from the current year to month view", () => {
    const anchor = shiftAnchor("year", d("2025-12-01"), 1);
    expect(clampToCurrentPeriod("year", anchor, today)).toBe(anchor);
    expect(clampToCurrentPeriod("month", anchor, today)).toBe(today);
  });
});
