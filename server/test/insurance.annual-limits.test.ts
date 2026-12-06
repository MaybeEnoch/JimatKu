import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { activeClaims, confirm, manualReceipt, memberId } from "./receiptApi.js";
import type { InsurancePolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each(["shared", "individual", "hospital"])("tracks annual benefit limits for %s claims", async (kind) => {
  const draft = await testRequest(app).post("/api/policies/insurance/drafts").send({ from: "active" });
  expect(draft.status).toBe(201);
  const config = draft.body.config as InsurancePolicy;
  const benefit = config.benefits.find((b) => b.id === (kind === "hospital" ? "supplies" : "opd_gp"))!;
  benefit.annualLimitSen = 15000;
  benefit.copay = { panelPercent: 0, nonPanelPercent: 0 };
  config.coInsurance = null;
  if (kind === "individual") benefit.limitGroupId = null;
  expect((await testRequest(app).put(`/api/policies/insurance/draft/${draft.body.id}`).send(config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/insurance/versions/${draft.body.id}/activate`)).status).toBe(200);

  const make = async () => {
    const id = await manualReceipt(app, {
      date: "2026-11-20", memberId: memberId("Aina"), amountSen: 10000,
      expenseType: kind === "hospital" ? "hospital_supplies_services" : "gp_consultation",
    });
    if (kind === "hospital") expect((await testRequest(app).patch(`/api/receipts/${id}`).send({ documentType: "hospital_bill" })).status).toBe(200);
    return id;
  };
  const firstId = await make();
  const first = await confirm(app, firstId);
  expect(first.insurancePaysSen).toBe(10000);
  // Rechecking must exclude its own usage and retain the original claim.
  expect((await confirm(app, firstId)).insurancePaysSen).toBe(10000);
  const secondId = await make();
  expect((await confirm(app, secondId)).insurancePaysSen).toBe(5000);
  const thirdId = await make();
  expect((await confirm(app, thirdId)).insurancePaysSen).toBe(0);

  const secondClaim = activeClaims(secondId, "insurance")[0];
  expect((await testRequest(app).patch(`/api/claims/${secondClaim.id}`).send({ status: "cancelled" })).status).toBe(200);
  expect((await confirm(app, thirdId)).insurancePaysSen).toBe(5000);
});
