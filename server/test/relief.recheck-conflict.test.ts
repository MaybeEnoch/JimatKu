import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, memberId, uploadOne } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";
import { db } from "../src/db/index.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

it.each([
  { status: "kept", coverage: 48000 },
  { status: "filed", coverage: 40000 },
  { status: "kept", coverage: 30000 },
])("checks $status dental relief against dental costs, excluding unrelated parking (coverage $coverage)", async ({ status, coverage }) => {
  const created = await testRequest(app).post("/api/receipts/manual").send({
    documentType: "receipt", merchantName: "Dental and parking", date: "2026-11-20", patientMemberId: memberId("Aina"), totalSen: 68000,
    lineItems: [
      { description: "Dental", quantity: 1, unitPriceSen: 48000, amountSen: 48000, expenseType: "dental_routine", flags: {} },
      { description: "Parking", quantity: 1, unitPriceSen: 20000, amountSen: 20000, expenseType: "parking", flags: {} },
    ],
  });
  expect(created.status).toBe(201);
  const id = created.body.id;
  expect((await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("01-dental-aina-rm480.png"))).status).toBe(200);
  expect((await confirm(app, id)).reliefSen).toBe(18000);
  const relief = (await testRequest(app).get(`/api/receipts/${id}`)).body.taxReliefRecords.find((r: { status: string }) => r.status === "planned");
  expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "kept" })).status).toBe(200);
  if (status === "filed") expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "filed" })).status).toBe(200);
  const before = (await testRequest(app).get(`/api/receipts/${id}`)).body;
  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  (draft.body.config as CompanyPolicy).benefits.find(b => b.id === "dental")!.annualLimitSen = coverage;
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(draft.body.config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);
  const result = await testRequest(app).post(`/api/receipts/${id}/check`);
  if (coverage === 30000) {
    expect(result.status).toBe(200);
    expect(result.body.reliefSen).toBe(18000);
    expect(result.body.lineItems.map((li: { reliefSen: number }) => li.reliefSen)).toEqual([18000, 0]);
  } else {
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe("locked_relief_conflict");
    expect(result.body.error.details.conflicts[0]).toMatchObject({ reliefSen: 18000, availableSen: 48000 - coverage });
    const after = (await testRequest(app).get(`/api/receipts/${id}`)).body;
    expect(after.currentCheck).toEqual(before.currentCheck);
    expect(after.claims).toEqual(before.claims);
    expect(after.taxReliefRecords).toEqual(before.taxReliefRecords);
    expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "cancelled" })).status).toBe(200);
    const recovered = await confirm(app, id);
    expect(recovered.companyPaysSen).toBe(coverage);
    expect(recovered.reliefSen).toBe(48000 - coverage);
  }
});

it.each(["kept", "filed"])("returns a recoverable conflict without changing %s relief or claims", async (status) => {
  const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
  const first = await confirm(app, id);
  expect(first.reliefSen).toBe(18000);
  const detail = await testRequest(app).get(`/api/receipts/${id}`);
  const relief = detail.body.taxReliefRecords.find((r: { status: string }) => r.status === "planned");
  expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "kept" })).status).toBe(200);
  if (status === "filed") expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "filed" })).status).toBe(200);
  const before = (await testRequest(app).get(`/api/receipts/${id}`)).body;
  const claims = activeClaims(id);

  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  expect(draft.status).toBe(201);
  const config = draft.body.config as CompanyPolicy;
  config.benefits.find((b) => b.id === "dental")!.annualLimitSen = 48000;
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);

  const result = await testRequest(app).post(`/api/receipts/${id}/check`);
  expect(result.status).toBe(409);
  expect(result.body.error).toMatchObject({
    code: "locked_relief_conflict",
    details: { receiptId: id, reliefSen: 18000, outOfPocketSen: 0 },
  });
  expect(result.body.error.message).toContain("Cancel the affected relief records");
  const after = (await testRequest(app).get(`/api/receipts/${id}`)).body;
  expect(after.currentCheck).toEqual(before.currentCheck);
  expect(after.taxReliefRecords).toEqual(before.taxReliefRecords);
  expect(activeClaims(id)).toEqual(claims);
  expect((db.prepare("SELECT COUNT(*) AS n FROM check_results WHERE receipt_id = ?").get(id) as { n: number }).n).toBe(1);

  // Following the response's recovery instruction allows the new reimbursement.
  expect((await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "cancelled" })).status).toBe(200);
  const recovered = await testRequest(app).post(`/api/receipts/${id}/check`);
  expect(recovered.status, JSON.stringify(recovered.body)).toBe(200);
  expect(recovered.body.companyPaysSen).toBe(48000);
  expect(recovered.body.reliefSen).toBe(0);
  expect(recovered.body.outOfPocketSen).toBe(0);
});
