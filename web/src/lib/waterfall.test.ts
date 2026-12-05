import { describe, expect, it } from "vitest";
import { waterfallSegments } from "./waterfall";

const sum = (s: { amountSen: number }[]) => s.reduce((a, b) => a + b.amountSen, 0);

describe("waterfall segments", () => {
  it("headline dental receipt: insurance 0, company 300, you 180", () => {
    const s = waterfallSegments({ order: ["insurance", "company", "tax"], totalSen: 48000, insurancePaysSen: 0, companyPaysSen: 30000 });
    expect(s.map((x) => [x.key, x.amountSen])).toEqual([
      ["insurance", 0],
      ["company", 30000],
      ["you", 18000],
    ]);
    expect(sum(s)).toBe(48000);
  });

  it("respects company_first order", () => {
    const s = waterfallSegments({ order: ["company", "insurance", "tax"], totalSen: 8000, insurancePaysSen: 1600, companyPaysSen: 6000 });
    expect(s.map((x) => x.key)).toEqual(["company", "insurance", "you"]);
    expect(s[2].amountSen).toBe(400);
    expect(sum(s)).toBe(8000);
  });

  it("never exceeds the total even with bad data", () => {
    const s = waterfallSegments({ order: ["insurance", "company", "tax"], totalSen: 1000, insurancePaysSen: 900, companyPaysSen: 900 });
    expect(sum(s)).toBe(1000);
    expect(s.every((x) => x.amountSen >= 0)).toBe(true);
  });
});
