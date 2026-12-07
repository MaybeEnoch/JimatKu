import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validatePolicy } from "../src/config/policySchemas.js";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../src/config/defaults/${name}`, import.meta.url), "utf8"));

const company = () => load("acme-company-policy.json");
const insurance = () => load("myhealth-plus-policy.json");

function errorsOf(kind: "company" | "insurance", config: unknown) {
  const r = validatePolicy(kind, config);
  if (r.ok) throw new Error("expected the config to be invalid");
  return r.errors;
}

describe("policy schemas", () => {
  it("accepts both default configs", () => {
    const c = validatePolicy("company", company());
    const i = validatePolicy("insurance", insurance());
    expect(c.ok ? [] : c.errors).toEqual([]);
    expect(i.ok ? [] : i.errors).toEqual([]);
  });

  it("rejects a per-visit cap above the annual limit with the exact path", () => {
    const c = company();
    const idx = c.benefits.findIndex((b: { id: string }) => b.id === "outpatient_gp");
    c.benefits[idx].perVisitLimitSen = c.benefits[idx].annualLimitSen + 1;
    expect(errorsOf("company", c)).toContainEqual({
      path: `benefits.${idx}.perVisitLimitSen`,
      message: "cannot be more than the annual limit",
    });
  });

  it("rejects a duplicate benefit id", () => {
    const c = company();
    c.benefits[1].id = c.benefits[0].id;
    expect(errorsOf("company", c).map((e) => e.path)).toContain("benefits.1.id");
  });

  it("rejects an unknown expense type", () => {
    const c = company();
    c.benefits[0].coveredExpenseTypes.push("massage_chair");
    expect(errorsOf("company", c).some((e) => e.path.startsWith("benefits.0.coveredExpenseTypes"))).toBe(true);
  });

  it("rejects an expense type that is both covered and excluded", () => {
    const c = company();
    c.benefits[0].excludedExpenseTypes.push(c.benefits[0].coveredExpenseTypes[0]);
    expect(errorsOf("company", c).map((e) => e.path)).toContain("benefits.0.excludedExpenseTypes");
  });

  it("requires people and expense types on enabled benefits", () => {
    const c = company();
    c.benefits[0].coveredRelationships = [];
    expect(errorsOf("company", c).map((e) => e.path)).toContain("benefits.0.coveredRelationships");
  });

  it("checks benefit year order, length and the cut-off", () => {
    const c = company();
    c.benefitYear.end = "2027-06-30";
    c.claimRules.yearEndCutoff = "2026-12-01";
    const paths = errorsOf("company", c).map((e) => e.path);
    expect(paths).toContain("benefitYear.end");
    expect(paths).toContain("claimRules.yearEndCutoff");
  });

  it("rejects an impossible date", () => {
    const c = company();
    c.benefitYear.start = "2026-02-30";
    expect(errorsOf("company", c).map((e) => e.path)).toContain("benefitYear.start");
  });

  it("rejects a limit group reference that does not exist", () => {
    const i = insurance();
    const idx = i.benefits.findIndex((b: { limitGroupId?: string }) => b.limitGroupId);
    i.benefits[idx].limitGroupId = "nope";
    expect(errorsOf("insurance", i).map((e) => e.path)).toContain(`benefits.${idx}.limitGroupId`);
  });

  it("rejects co-insurance over 100 percent and a child age over 30", () => {
    const i = insurance();
    i.coInsurance.percent = 120;
    expect(errorsOf("insurance", i).map((e) => e.path)).toContain("coInsurance.percent");
    const c = company();
    c.dependants.childMaxAge = 31;
    expect(errorsOf("company", c).map((e) => e.path)).toContain("dependants.childMaxAge");
  });
});

it("explains missing extracted policy fields without exposing validator type names", () => {
  const c = company();
  c.employer.name = null;
  c.benefitYear.carryForward = null;
  c.claimRules.submissionWindowDays = null;
  c.coordination = "not-a-valid-option";
  const errors = errorsOf("company", c);
  expect(errors).toContainEqual({ path: "employer.name", message: "Enter this information from your document." });
  expect(errors).toContainEqual({ path: "benefitYear.carryForward", message: "Choose Yes or No." });
  expect(errors).toContainEqual({ path: "claimRules.submissionWindowDays", message: "Enter a valid number." });
  expect(errors).toContainEqual({ path: "coordination", message: "Choose one of the available options." });
  expect(errors.every(e => !/received null|^Required$|Invalid enum/.test(e.message))).toBe(true);
});

describe("insurance day limits", () => {
  it("omits unstated optional fields while preserving unlimited caps, zero and explicit rules", () => {
    const config = insurance();
    config.planCode = null;
    config.insuredPersons[0].cardNo = null;
    config.waitingPeriods[0].conditions = null;
    config.benefits[0].scheduleNo = null;
    config.benefits[0].requires = null;
    config.benefits[0].timeWindow = { daysBeforeAdmission: 0, daysAfterDischarge: null, hoursAfterAccident: null };
    config.benefits[1].requires = { accidentRelated: true, prescribed: false, cosmetic: null };
    config.lifetimeLimitSen = null;
    const result = validatePolicy("insurance", config);
    expect(result.ok ? [] : result.errors).toEqual([]);
    if (!result.ok) return;
    expect(result.config.planCode).toBeUndefined();
    expect(result.config.insuredPersons[0].cardNo).toBeUndefined();
    expect(result.config.waitingPeriods[0].conditions).toBeUndefined();
    expect(result.config.benefits[0].scheduleNo).toBeUndefined();
    expect(result.config.benefits[0].requires).toBeUndefined();
    expect(result.config.benefits[0].timeWindow).toEqual({ daysBeforeAdmission: 0 });
    expect(result.config.benefits[1].requires).toEqual({ accidentRelated: true, prescribed: false });
    expect(result.config.lifetimeLimitSen).toBeNull();
    expect(config.benefits[0].scheduleNo).toBeNull(); // input is not mutated
  });

  it("still requires birth dates and submission rules when optional fields are empty", () => {
    const config = insurance();
    config.planCode = null;
    config.insuredPersons[0].dob = null;
    config.claimRules.submissionWindowDays = null;
    expect(errorsOf("insurance", config).map(e => e.path)).toEqual([
      "insuredPersons.0.dob", "claimRules.submissionWindowDays",
    ]);
  });

  it("rejects negative and fractional benefit time windows", () => {
    for (const key of ["daysBeforeAdmission", "daysAfterDischarge", "hoursAfterAccident"]) {
      for (const value of [-1, 1.5]) {
        const config = insurance();
        config.benefits[0].timeWindow = { [key]: value };
        expect(errorsOf("insurance", config).map(e => e.path)).toContain(`benefits.0.timeWindow.${key}`);
      }
    }
  });
  it("accepts zero-day treatment windows but requires a positive submission window", () => {
    const config = insurance();
    config.benefits[0].timeWindow = { daysBeforeAdmission: 0, daysAfterDischarge: 0, hoursAfterAccident: 0 };
    expect(validatePolicy("insurance", config).ok).toBe(true);
    for (const value of [-1, 0, 1.5]) {
      config.claimRules.submissionWindowDays = value;
      expect(errorsOf("insurance", config).map(e => e.path)).toContain("claimRules.submissionWindowDays");
    }
    config.claimRules.submissionWindowDays = 1;
    expect(validatePolicy("insurance", config).ok).toBe(true);
  });
});
