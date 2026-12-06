import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { confirm, manualReceipt, memberId } from "./receiptApi.js";
import type { InsurancePolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each(["overall", "shared", "benefit", "archived"])("shares the %s limit across entries for the same insured person", async (limit) => {
  const draft = await testRequest(app).post("/api/policies/insurance/drafts").send({ from: "active" });
  const config = draft.body.config as InsurancePolicy;
  const gp = config.benefits.find(b => b.id === "opd_gp")!;
  gp.copay = { panelPercent: 0, nonPanelPercent: 0 };
  if (limit === "shared") config.limitGroups.find(g => g.id === "opd_rider")!.annualLimitSen = 10000;
  else if (limit === "benefit") gp.annualLimitSen = 10000;
  else config.overallAnnualLimitSen = 10000;
  expect((await testRequest(app).put(`/api/policies/insurance/draft/${draft.body.id}`).send(config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/insurance/versions/${draft.body.id}/activate`)).status).toBe(200);
  const original = memberId("Danish");
  const make = (member: number) => manualReceipt(app, { date: "2026-11-20", memberId: member, expenseType: "gp_consultation", amountSen: 10000 });
  const firstId = await make(original);
  expect((await confirm(app, firstId)).insurancePaysSen).toBe(10000);
  const member = (await testRequest(app).get("/api/profile")).body.members.find((m: { id: number }) => m.id === original);
  if (limit === "archived") expect((await testRequest(app).delete(`/api/profile/members/${original}`)).status).toBe(200);
  const duplicate = await testRequest(app).post("/api/profile/members").send({ name: "DANISH BIN HAKIM", relationship: member.relationship, dob: member.dob, aliases: member.aliases });
  expect(duplicate.status).toBe(201);
  const secondId = await make(duplicate.body.id);
  expect((await confirm(app, secondId)).insurancePaysSen).toBe(0);
  expect((await confirm(app, secondId)).insurancePaysSen).toBe(0);
  const balances = (await testRequest(app).get("/api/balances")).body.insurance;
  const danish = balances.persons.find((p: { name: string }) => p.name.startsWith("Danish"));
  expect(danish.usedSen).toBe(10000);
  expect(danish.limitGroups.find((g: { id: string }) => g.id === "opd_rider").usedSen).toBe(10000);
  // Another insured person's allowance must remain independent.
  expect((await confirm(app, await make(memberId("Aina")))).insurancePaysSen).toBe(10000);
});
