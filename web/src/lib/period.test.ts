import { describe, expect, it } from "vitest";
import { periodLabel, rangeFor, shiftAnchor } from "./period";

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
  it("names a month, a year and a range", () => {
    expect(periodLabel("month", { from: "2026-12-01", to: "2026-12-31" }, "en-GB")).toBe("December 2026");
    expect(periodLabel("year", { from: "2026-01-01", to: "2026-12-31" }, "en-GB")).toBe("2026");
    expect(periodLabel("3m", { from: "2026-10-01", to: "2026-12-31" }, "en-GB")).toBe("Oct 2026 – Dec 2026");
    expect(periodLabel("week", { from: "2026-12-07", to: "2026-12-13" }, "en-GB")).toBe("7 Dec 2026 – 13 Dec 2026");
  });
});
