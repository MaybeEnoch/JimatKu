import { describe, expect, it } from "vitest";
import { parseRoute } from "./router";

describe("hash router", () => {
  it("parses every page", () => {
    expect(parseRoute("")).toEqual({ name: "home" });
    expect(parseRoute("#/")).toEqual({ name: "home" });
    expect(parseRoute("#/home")).toEqual({ name: "home" });
    expect(parseRoute("#/snap")).toEqual({ name: "snap" });
    expect(parseRoute("#/accounts")).toEqual({ name: "accounts", tab: "accounts" });
    expect(parseRoute("#/accounts/goals")).toEqual({ name: "accounts", tab: "goals" });
    expect(parseRoute("#/dashboard")).toEqual({ name: "dashboard" });
    expect(parseRoute("#/tax")).toEqual({ name: "taxOverall" });
    expect(parseRoute("#/journey")).toEqual({ name: "journey" });
    expect(parseRoute("#/journey/3")).toEqual({ name: "journeyStep", step: 3 });
    expect(parseRoute("#/receipts")).toEqual({ name: "receipts" });
    expect(parseRoute("#/receipts/12")).toEqual({ name: "receipt", id: 12 });
    expect(parseRoute("#/settings")).toEqual({ name: "settings", section: null });
    expect(parseRoute("#/settings/claim-back")).toEqual({ name: "settings", section: "claim-back" });
    expect(parseRoute("#/handbook")).toEqual({ name: "handbook" });
    expect(parseRoute("#/insurance/")).toEqual({ name: "insurance" });
    expect(parseRoute("#/profile")).toEqual({ name: "profile" });
  });
  it("rejects unknown paths", () => {
    expect(parseRoute("#/receipts/abc").name).toBe("not_found");
    expect(parseRoute("#/settings/nope").name).toBe("not_found");
    expect(parseRoute("#/nope").name).toBe("not_found");
  });
});
