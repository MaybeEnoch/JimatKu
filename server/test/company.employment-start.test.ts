import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, manualReceipt, memberId, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

it.each(["2026-11-21", "2027-01-01"])("does not reimburse a receipt before employment on %s", async (start) => {
  expect((await testRequest(app).patch("/api/profile").send({ employmentStartDate: start })).status).toBe(200);
  const id = await manualReceipt(app, { date: "2026-11-20", memberId: memberId("Aina"), expenseType: "dental_routine", amountSen: 48000 });
  const result = await confirm(app, id);
  expect(result.companyPaysSen).toBe(0);
  expect(result.channels.company.reason).toContain("predates your employment");
  expect(activeClaims(id, "company")).toEqual([]);
  if (start === "2027-01-01") {
    const balances = await testRequest(app).get("/api/balances");
    expect(balances.body.company.find((b: { benefitId: string }) => b.benefitId === "dental").limitSen).toBe(0);
  }
});

it("covers expenses on the employment start date using the prorated limit", async () => {
  expect((await testRequest(app).patch("/api/profile").send({ employmentStartDate: "2026-11-01" })).status).toBe(200);
  const id = await manualReceipt(app, { date: "2026-11-01", memberId: memberId("Aina"), expenseType: "dental_routine", amountSen: 48000 });
  expect((await confirm(app, id)).companyPaysSen).toBe(5000);
});

it("keeps a submitted claim fixed when the profile employment date changes", async () => {
  const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
  await confirm(app, id);
  const claim = activeClaims(id, "company")[0];
  expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" })).status).toBe(200);
  expect((await testRequest(app).patch("/api/profile").send({ employmentStartDate: "2027-01-01" })).status).toBe(200);
  const result = await confirm(app, id);
  expect(result.companyPaysSen).toBe(30000);
  expect(activeClaims(id, "company")).toEqual([{ ...claim, status: "submitted" }]);
});
