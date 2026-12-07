import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diffPolicies, normalizePolicy, type UploadedDoc } from "../src/ai/normalizePolicy.js";
import { buildPolicyPrompts } from "../src/ai/policyPrompts.js";

const docs: UploadedDoc[] = [
  { id: "d1", fileName: "handbook.pdf", title: "handbook", issuedOn: null, precedence: 1, sha256: "x" },
  { id: "d2", fileName: "memo.pdf", title: "memo", issuedOn: "2026-06-16", precedence: 2, sha256: "y" },
];
const acme = () =>
  JSON.parse(readFileSync(new URL("../src/config/defaults/acme-company-policy.json", import.meta.url), "utf8"));

describe("normalizePolicy", () => {
  it("does not request unstated optional insurance fields, but keeps required missing information", () => {
    const raw = JSON.parse(readFileSync(new URL("../src/config/defaults/myhealth-plus-policy.json", import.meta.url), "utf8"));
    raw.planCode = null;
    raw.benefits[0].requires = null;
    raw.benefits[0].timeWindow = { daysBeforeAdmission: 30, daysAfterDischarge: null };
    raw.insuredPersons[0].dob = null;
    raw.claimRules.submissionWindowDays = null;
    raw.missing = [
      "planCode", "insuredPersons[0].cardNo", "waitingPeriods.0.conditions",
      "benefits.0.scheduleNo", "benefits.0.requires", "benefits.0.timeWindow.daysAfterDischarge",
      `benefits.${raw.benefits[0].id}.scheduleNo`,
      "insuredPersons.0.dob", "claimRules.submissionWindowDays",
    ];
    const result = normalizePolicy("insurance", raw, docs);
    expect(result.valid).toBe(false);
    expect(result.missing.map(field => field.path)).toEqual(["insuredPersons.0.dob", "claimRules.submissionWindowDays"]);
    expect(result.warnings.map(field => field.path)).toEqual(["insuredPersons.0.dob", "claimRules.submissionWindowDays"]);
    expect(raw.benefits[0].timeWindow.daysAfterDischarge).toBeNull();
  });

  it("coerces RM strings, slugifies ids, drops unknown expense types and bad citations", () => {
    const raw = {
      benefits: [
        {
          id: "Outpatient GP",
          name: "Outpatient GP",
          annualLimitSen: "RM1,500",
          perVisitLimitSen: "RM80.00",
          coveredExpenseTypes: ["gp_consultation", "massage"],
          source: [
            { documentId: "d1", fileName: "handbook.pdf", page: 2, quote: "RM1,500 per year" },
            { documentId: "made-up", fileName: "other.pdf", page: 1, quote: "??" },
          ],
          confidence: 0.9,
        },
        { id: "Outpatient GP", name: "Outpatient GP (spouse)" },
      ],
      conflicts: [
        { path: "benefits.x", values: [{ value: 1, documentId: "d1", quote: "a" }, { value: 2, documentId: "memo.pdf", quote: "b" }], chosen: 2, reason: "memo" },
        { path: "benefits.y", values: [{ value: 1, documentId: "nope", quote: "a" }], chosen: 1, reason: "" },
      ],
      missing: ["claimRules.paymentSchedule"],
    };
    const n = normalizePolicy("company", raw, docs);
    const [gp, gp2] = n.config.benefits as unknown as Record<string, unknown>[];
    expect(gp.id).toBe("outpatient_gp");
    expect(gp2.id).toBe("outpatient_gp_2");
    expect(gp.annualLimitSen).toBe(150000);
    expect(gp.perVisitLimitSen).toBe(8000);
    expect(gp.coveredExpenseTypes).toEqual(["gp_consultation"]);
    expect(n.warnings.map((w) => w.message)).toContain("Unknown expense type 'massage' on benefit outpatient_gp was removed");
    expect(gp.source).toEqual([{ documentId: "d1", fileName: "handbook.pdf", page: 2, quote: "RM1,500 per year" }]);
    expect(gp.confidence).toBe(0.5);
    expect(n.conflicts).toHaveLength(1);
    expect(n.conflicts[0].values[1].documentId).toBe("d2");
    expect(n.missing.map((m) => m.path)).toEqual(["claimRules.yearEndCutoff"]); // payment schedule is optional
    expect(n.valid).toBe(false); // employer, benefit year etc. are missing: never filled with guesses
    expect(n.warnings.some((w) => w.path === "employer")).toBe(true);
    expect((n.config as unknown as { documents: { id: string }[] }).documents.map((d) => d.id)).toEqual(["d1", "d2"]);
  });

  it("diffs by benefit id and formats money", () => {
    const before = acme();
    const after = acme();
    after.benefits.find((b: { id: string }) => b.id === "optical").annualLimitSen = 30000;
    after.benefits.find((b: { id: string }) => b.id === "optical").confidence = 0.1;
    after.benefits.push({ ...after.benefits[0], id: "new_one", name: "New one" });
    const diff = diffPolicies("company", before, after);
    expect(diff).toContainEqual({ path: "benefits.optical.annualLimitSen", label: "Optical: Annual limit", before: "RM400.00", after: "RM300.00" });
    expect(diff).toContainEqual({ path: "benefits.new_one", label: "Added: New one", before: null, after: "New one" });
    expect(diff).toHaveLength(2);
  });
});

describe("policy prompts", () => {
  it("fills every slot", () => {
    for (const kind of ["company", "insurance"] as const) {
      const { system, user } = buildPolicyPrompts(kind, docs, "2026-12-04");
      expect(system).not.toMatch(/\{\{/);
      expect(system).toContain("1. id: d1 | fileName: handbook.pdf | precedence: 1 | issuedOn: unknown");
      expect(system).toContain("gp_consultation (GP consultation)");
      expect(system).toContain(kind === "company" ? "export interface CompanyPolicy" : "export interface InsurancePolicy");
      expect(user).toContain("Today's date is 2026-12-04");
    }
  });
});

it("carries friendly, field-addressable validation warnings into extraction results", () => {
  const raw = acme();
  raw.employer.name = null;
  const result = normalizePolicy("company", raw, docs);
  expect(result.valid).toBe(false);
  expect(result.warnings).toContainEqual({ path: "employer.name", message: "Enter this information from your document." });
  expect(result.config.employer.name).toBeNull(); // Keep the unknown value for review; never invent it.
});
