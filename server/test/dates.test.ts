import { describe, expect, it } from "vitest";
import { isRealDate, addDays, ageOn, diffDays, minDate, isWithin } from "../src/lib/dates.js";

describe("isRealDate", () => {
  it("rejects impossible dates", () => {
    expect(isRealDate("2026-02-30")).toBe(false);
    expect(isRealDate("2026-99-99")).toBe(false);
    expect(isRealDate("2026-13-01")).toBe(false);
    expect(isRealDate("04-12-2026")).toBe(false);
    expect(isRealDate("2026-2-3")).toBe(false);
  });
  it("accepts real dates", () => {
    expect(isRealDate("2026-02-28")).toBe(true);
    expect(isRealDate("2024-02-29")).toBe(true);
    expect(isRealDate("2026-12-04")).toBe(true);
  });
});

describe("addDays", () => {
  it("crosses the year boundary", () => {
    expect(addDays("2026-11-18", 60)).toBe("2027-01-17");
  });
  it("handles negative offsets", () => {
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("ageOn / diffDays / minDate / isWithin", () => {
  it("computes whole years", () => {
    expect(ageOn("2022-02-22", "2026-01-01")).toBe(3);
    expect(ageOn("2022-02-22", "2026-02-22")).toBe(4);
  });
  it("diffs days", () => {
    expect(diffDays("2027-01-17", "2026-11-18")).toBe(60);
  });
  it("minDate and isWithin", () => {
    expect(minDate("2026-03-01", "2025-12-31")).toBe("2025-12-31");
    expect(isWithin("2026-06-01", "2026-01-01", "2026-12-31")).toBe(true);
    expect(isWithin("2027-01-01", "2026-01-01", "2026-12-31")).toBe(false);
    expect(isWithin("2026-01-01", "2026-01-01", "2026-12-31")).toBe(true);
  });
});
