import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, uploadOne } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

it.each(["pending", "submitted", "paid"])("handles a %s claim when the active benefit year changes", async (status) => {
  const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
  await confirm(app, id);
  const claim = activeClaims(id, "company")[0];
  if (status !== "pending") expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" })).status).toBe(200);
  if (status === "paid") expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "paid" })).status).toBe(200);

  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  expect(draft.status).toBe(201);
  const config = draft.body.config as CompanyPolicy;
  config.benefitYear.start = "2027-01-01";
  config.benefitYear.end = "2027-12-31";
  config.claimRules.yearEndCutoff = "2028-01-15";
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);

  const result = await testRequest(app).post(`/api/receipts/${id}/check`);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.companyPaysSen).toBe(status === "pending" ? 0 : 30000);
  expect(result.body.insurancePaysSen + result.body.companyPaysSen + result.body.outOfPocketSen).toBe(48000);
  expect(result.body.channels.company.status).toBe(status === "pending" ? "out_of_period" : "locked");
  expect(activeClaims(id, "company")).toEqual(status === "pending" ? [] : [{ ...claim, status }]);
  const balances = await testRequest(app).get("/api/balances");
  expect(balances.body.company.find((b: { benefitId: string }) => b.benefitId === "dental").usedSen).toBe(0);
});
