import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, uploadOne } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";
import { db } from "../src/db/index.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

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
