import { describe, expect, it } from "vitest";
import { parseRoute } from "./router";

describe("hash router", () => {
  it("parses every page", () => {
    expect(parseRoute("")).toEqual({ name: "snap" });
    expect(parseRoute("#/")).toEqual({ name: "snap" });
    expect(parseRoute("#/snap")).toEqual({ name: "snap" });
    expect(parseRoute("#/dashboard")).toEqual({ name: "dashboard" });
    expect(parseRoute("#/account")).toEqual({ name: "account" });
    expect(parseRoute("#/receipts")).toEqual({ name: "receipts" });
    expect(parseRoute("#/receipts/12")).toEqual({ name: "receipt", id: 12 });
    expect(parseRoute("#/handbook")).toEqual({ name: "handbook" });
    expect(parseRoute("#/insurance/")).toEqual({ name: "insurance" });
    expect(parseRoute("#/profile")).toEqual({ name: "profile" });
  });
  it("rejects unknown paths", () => {
    expect(parseRoute("#/receipts/abc").name).toBe("not_found");
    expect(parseRoute("#/nope").name).toBe("not_found");
  });
});
