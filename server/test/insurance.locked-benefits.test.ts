import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, memberId } from "./receiptApi.js";
import { activateVersion, getActiveVersion, insertDraftVersion } from "../src/services/policyStore.js";
import type { CompanyPolicy, InsurancePolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

async function mixedReceipt() {
  const created = await testRequest(app).post("/api/receipts/manual").send({
    documentType: "receipt", merchantName: "Test Clinic", date: "2026-11-20",
    patientMemberId: memberId("Aina"), totalSen: 20000,
    lineItems: [
      { description: "GP", quantity: 1, unitPriceSen: 10000, amountSen: 10000, expenseType: "gp_consultation", flags: { panelProvider: true } },
      { description: "Accidental dental", quantity: 1, unitPriceSen: 10000, amountSen: 10000, expenseType: "dental_routine", flags: { accidentRelated: true } },
    ],
  });
  expect(created.status).toBe(201);
  const id = created.body.id;
  expect((await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("01-dental-aina-rm480.png"))).status).toBe(200);
  const first = await confirm(app, id);
  expect(first.insurancePaysSen).toBe(20000);
  const before = activeClaims(id, "insurance");
  expect(before).toHaveLength(2);
  return { id, before };
}

it.each(["opd_gp", "accidental_dental"])("keeps other benefits pending when %s is submitted", async (benefitId) => {
  const { id, before } = await mixedReceipt();
  const locked = before.find((c) => c.benefit_id === benefitId)!;
  expect((await testRequest(app).patch(`/api/claims/${locked.id}`).send({ status: "submitted" })).status).toBe(200);

  // Locked allocations come from the original version even if the active mapping changes.
  const config = structuredClone(getActiveVersion("insurance")!.config) as InsurancePolicy;
  config.benefits.find((b) => b.id === benefitId)!.expenseTypes = ["lab_test"];
  activateVersion("insurance", insertDraftVersion("insurance", config, "manual").id);
  for (let n = 0; n < 2; n++) {
    const result = await testRequest(app).post(`/api/receipts/${id}/check`);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.insurancePaysSen).toBe(20000);
    expect(result.body.lineItems.map((li: { insuranceSen: number }) => li.insuranceSen)).toEqual([10000, 10000]);
    expect(activeClaims(id, "insurance")).toEqual(before.map((c) => ({ ...c, status: c.id === locked.id ? "submitted" : "pending" })));
  }
});

it("reserves submitted insurance on its original lines when coordination becomes company-first", async () => {
  const { id, before } = await mixedReceipt();
  const locked = before.find((c) => c.benefit_id === "opd_gp")!;
  expect((await testRequest(app).patch(`/api/claims/${locked.id}`).send({ status: "submitted" })).status).toBe(200);
  const company = structuredClone(getActiveVersion("company")!.config) as CompanyPolicy;
  company.coordination = "company_first";
  activateVersion("company", insertDraftVersion("company", company, "manual").id);

  const result = await testRequest(app).post(`/api/receipts/${id}/check`);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.insurancePaysSen).toBe(10000);
  expect(result.body.companyPaysSen).toBe(10000);
  expect(result.body.lineItems.map((li: { insuranceSen: number }) => li.insuranceSen)).toEqual([10000, 0]);
  expect(activeClaims(id, "insurance")).toEqual([{ ...locked, status: "submitted" }]);
});
