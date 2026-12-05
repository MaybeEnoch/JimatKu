import { describe, expect, it } from "vitest";
import { rmToSen, percentOf, minSen, sumSen, formatRM, assertSen } from "../src/lib/money.js";

describe("rmToSen", () => {
  it("parses comma-grouped strings", () => {
    expect(rmToSen("1,234.50")).toBe(123450);
  });
  it("parses one decimal place", () => {
    expect(rmToSen("0.1")).toBe(10);
  });
  it("parses an RM prefix", () => {
    expect(rmToSen("RM 12.3")).toBe(1230);
  });
  it("parses a number", () => {
    expect(rmToSen(12.3)).toBe(1230);
  });
  it("rejects negatives, extra decimals and garbage", () => {
    expect(() => rmToSen("-1")).toThrow();
    expect(() => rmToSen("1.234")).toThrow();
    expect(() => rmToSen("abc")).toThrow();
    expect(() => rmToSen(-5)).toThrow();
  });
});

describe("percentOf", () => {
  it("computes 20 percent of RM80", () => {
    expect(percentOf(8000, 20)).toBe(1600);
  });
  it("rounds half up: 10 percent of RM7,990", () => {
    expect(percentOf(799000, 10)).toBe(79900);
  });
  it("rounds half up exactly at 0.5 sen", () => {
    expect(percentOf(150, 5)).toBe(8); // 7.5 -> 8
  });
});

describe("minSen / sumSen / formatRM / assertSen", () => {
  it("min and sum", () => {
    expect(minSen(300, 500, 400)).toBe(300);
    expect(sumSen(100, 250)).toBe(350);
  });
  it("formats", () => {
    expect(formatRM(123450)).toBe("RM1,234.50");
    expect(formatRM(5)).toBe("RM0.05");
  });
  it("assertSen rejects fractions and negatives", () => {
    expect(() => assertSen(1.5)).toThrow();
    expect(() => assertSen(-1)).toThrow();
    expect(() => assertSen(Number.NaN)).toThrow();
  });
});
