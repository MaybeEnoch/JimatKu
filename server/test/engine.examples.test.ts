import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCheck, emptyUsage, MEDICAL_EXPENSE_TYPES, type EngineInput, type EngineMember } from "../src/engine/index.js";
import { matchMember } from "../src/domain/matchMember.js";
import { getReliefTable } from "../src/config/reliefs.js";
import type { CompanyPolicy, ExtractedReceipt, InsurancePolicy } from "../src/config/policyTypes.js";

const json = (name: string) => JSON.parse(readFileSync(new URL(`../src/config/defaults/${name}`, import.meta.url), "utf8"));
const company = json("acme-company-policy.json") as CompanyPolicy;
const insurance = json("myhealth-plus-policy.json") as InsurancePolicy;
const manifest = json("example-receipts.json") as {
  receipts: { title: string; fileName: string; extraction: ExtractedReceipt; expected: Record<string, any> }[];
};

export const MEMBERS: EngineMember[] = [
  { id: 1, name: "Aina Rahman", relationship: "self", dob: "1992-05-14", aliases: ["AINA BINTI RAHMAN", "AINA RAHMAN"], isStudying: false },
  { id: 2, name: "Hakim Ismail", relationship: "spouse", dob: "1990-03-02", aliases: ["HAKIM BIN ISMAIL"], isStudying: false },
  { id: 3, name: "Danish", relationship: "child", dob: "2018-08-09", aliases: ["DANISH BIN HAKIM"], isStudying: false },
  { id: 4, name: "Farah", relationship: "child", dob: "2022-02-22", aliases: ["FARAH BINTI HAKIM"], isStudying: false },
  { id: 5, name: "Rohani Abdullah", relationship: "parent", dob: "1960-07-11", aliases: ["ROHANI BINTI ABDULLAH"], isStudying: false },
];

export function inputFor(e: ExtractedReceipt, overrides: Partial<EngineInput> = {}): EngineInput {
  const member = matchMember(e.patientName, MEMBERS) ?? MEMBERS[0]; // no patient printed: self (10 is chosen at review)
  return {
    receipt: {
      id: 1,
      documentType: e.documentType,
      date: e.date!,
      dischargeDate: e.dischargeDate ?? null,
      diagnosis: e.diagnosis,
      totalSen: e.totalSen,
      preApprovalConfirmed: false,
      lineItems: e.lineItems.map((li, i) => ({ id: i + 1, ...li })),
    },
    member,
    company: { versionId: 1, config: company },
    insurance: { versionId: 2, config: insurance },
    reliefTable: getReliefTable(2026),
    profile: { employmentType: "permanent_confirmed", employmentStartDate: "2021-04-01", marginalTaxRatePercent: 19 },
    today: "2026-12-04",
    usage: emptyUsage(),
    lockedClaims: [],
    lockedReliefs: [],
    ...overrides,
  };
}

describe("engine against the example receipt manifest", () => {
  for (const ex of manifest.receipts) {
    it(ex.title, () => {
      const { result } = runCheck(inputFor(ex.extraction));
      const exp = ex.expected;
      const ins = result.channels.insurance;
      const co = result.channels.company;
      const tax = result.channels.tax;

      expect(ins.status).toBe(exp.insurance.status);
      expect(ins.amountSen).toBe(exp.insurance.paidSen);
      if (exp.insurance.deadline) expect(ins.deadline).toBe(exp.insurance.deadline);
      if (exp.insurance.benefitId) expect(ins.benefitId).toBe(exp.insurance.benefitId);
      if (exp.insurance.breakdown) expect(ins.breakdown).toEqual(exp.insurance.breakdown);

      expect(co.status).toBe(exp.company.status);
      expect(co.amountSen).toBe(exp.company.paidSen);
      if (exp.company.status === "claimable") {
        expect(co.benefitId).toBe(exp.company.benefitId);
        expect(co.deadline).toBe(exp.company.deadline);
        expect(co.remainingAfterSen).toBe(exp.company.remainingAfterSen);
      }

      expect(result.outOfPocketSen).toBe(exp.outOfPocketSen);
      expect(tax.status).toBe(exp.tax.status);
      expect(result.reliefSen).toBe(exp.tax.reliefSen);
      expect(result.estTaxSavedSen).toBe(exp.tax.estTaxSavedSen);
      expect(tax.items[0]?.itemCode ?? null).toBe(exp.tax.reliefCode);
      if (exp.tax.pool) expect(tax.items[0].poolCode).toBe(exp.tax.pool);

      // the line-item ledger never pays more than an item costs
      for (const li of result.lineItems) {
        expect(li.insuranceSen + li.companySen + li.netSen).toBe(li.amountSen);
      }
      // medical-set sanity
      expect(MEDICAL_EXPENSE_TYPES.has("gp_consultation")).toBe(true);
    });
  }

  it("is deterministic", () => {
    const input = inputFor(manifest.receipts[0].extraction);
    expect(runCheck(input)).toEqual(runCheck(input));
  });
});
