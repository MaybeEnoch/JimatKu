import { describe, expect, it } from "vitest";
import { daysLeftLabel, formatDate, formatRM, parseRMInput, senToInput } from "./format";

describe("money formatting", () => {
  it("formats sen as ringgit", () => {
    expect(formatRM(123450)).toBe("RM1,234.50");
    expect(formatRM(0)).toBe("RM0.00");
    expect(formatRM(5)).toBe("RM0.05");
    expect(formatRM(-18000)).toBe("-RM180.00");
    expect(formatRM(null)).toBe("—");
  });

  it("parses typed amounts without float maths", () => {
    expect(parseRMInput("1,234.5")).toBe(123450);
    expect(parseRMInput("RM 0.1")).toBe(10);
    expect(parseRMInput("300")).toBe(30000);
    expect(parseRMInput("")).toBeNull();
    expect(() => parseRMInput("abc")).toThrow();
    expect(() => parseRMInput("1.234")).toThrow();
    expect(() => parseRMInput("-0.02")).toThrow();
    expect(parseRMInput("-0.02", true)).toBe(-2);
  });

  it("round-trips through the input format", () => {
    expect(parseRMInput(senToInput(48000))).toBe(48000);
    expect(senToInput(-2)).toBe("-0.02");
    expect(parseRMInput(senToInput(-2), true)).toBe(-2);
  });
});

describe("dates", () => {
  it("formats ISO dates", () => {
    expect(formatDate("2027-01-15")).toBe("15 Jan 2027");
    expect(formatDate(null)).toBe("—");
  });
  it("labels days left", () => {
    expect(daysLeftLabel(42)).toBe("42 days");
    expect(daysLeftLabel(1)).toBe("tomorrow");
    expect(daysLeftLabel(-3)).toBe("3 days ago");
  });
});
