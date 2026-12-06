import { afterAll, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { activeClaims, confirm, manualReceipt, memberId } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

it("uses each claim's saved policy version for benefit names", async () => {
  const make = () => manualReceipt(app, { date: "2026-11-20", memberId: memberId("Aina"), expenseType: "dental_routine", amountSen: 10000 });
  const first = await make();
  await confirm(app, first);
  const oldId = activeClaims(first, "company")[0].id;
  const original = (await testRequest(app).get("/api/claims")).body.find((c: { id: number }) => c.id === oldId).benefitName;
  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  expect(draft.status).toBe(201);
  (draft.body.config as CompanyPolicy).benefits.find((b) => b.id === "dental")!.name = "Renamed Dental Benefit";
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(draft.body.config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);
  const second = await make();
  await confirm(app, second);
  const newId = activeClaims(second, "company")[0].id;
  const list = (await testRequest(app).get("/api/claims")).body as { id: number; benefitName: string }[];
  expect(list.find((c) => c.id === oldId)!.benefitName).toBe(original);
  expect(list.find((c) => c.id === newId)!.benefitName).toBe("Renamed Dental Benefit");

  // An explicit re-check updates the pending claim to the new policy version.
  await confirm(app, first);
  const refreshed = (await testRequest(app).get("/api/claims")).body as { id: number; benefitName: string }[];
  expect(refreshed.find((c) => c.id === oldId)!.benefitName).toBe("Renamed Dental Benefit");
});
