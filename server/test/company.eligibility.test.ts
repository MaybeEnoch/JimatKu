import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { activeClaims, confirm, manualReceipt, memberId } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each([false, true])("does not grant full coverage for missing eligibility rules (all missing: %s)", async (allMissing) => {
  expect((await testRequest(app).patch("/api/profile").send({ employmentType: "probation" })).status).toBe(200);
  const id = await manualReceipt(app, { date: "2026-11-20", memberId: memberId("Aina"), expenseType: "dental_routine", amountSen: 48000 });
  expect((await confirm(app, id)).companyPaysSen).toBe(0);
  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  expect(draft.status).toBe(201);
  const config = draft.body.config as CompanyPolicy;
  config.eligibility.rules = allMissing ? [] : config.eligibility.rules.filter((r) => r.employmentType !== "probation");
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);
  const result = await confirm(app, id);
  expect(result.companyPaysSen).toBe(0);
  expect(result.channels.company.reason).toContain("employment type");
  expect(activeClaims(id, "company")).toEqual([]);
});
