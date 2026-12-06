import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, memberId } from "./receiptApi.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";
import { db } from "../src/db/index.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => { resetDatabase(); clearUploads(); });

it.each(["submitted", "paid", "legacy"])("keeps %s dental payments on dental items after a policy edit", async (status) => {
  const created = await testRequest(app).post("/api/receipts/manual").send({
    documentType: "receipt", merchantName: "Mixed receipt", date: "2026-11-20", patientMemberId: memberId("Aina"), totalSen: 78000,
    lineItems: [
      { description: "Dental", quantity: 1, unitPriceSen: 48000, amountSen: 48000, expenseType: "dental_routine", flags: {} },
      { description: "Books", quantity: 1, unitPriceSen: 30000, amountSen: 30000, expenseType: "book", flags: {} },
    ],
  });
  expect(created.status).toBe(201);
  const id = created.body.id;
  expect((await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("01-dental-aina-rm480.png"))).status).toBe(200);
  expect((await confirm(app, id)).companyPaysSen).toBe(60000);
  const before = activeClaims(id, "company");
  const dental = before.find(c => c.benefit_id === "dental")!;
  expect((await testRequest(app).patch(`/api/claims/${dental.id}`).send({ status: "submitted" })).status).toBe(200);
  if (status === "paid") expect((await testRequest(app).patch(`/api/claims/${dental.id}`).send({ status: "paid" })).status).toBe(200);
  if (status === "legacy") {
    const row = db.prepare("SELECT id, result_json FROM check_results WHERE receipt_id = ?").get(id) as { id: number; result_json: string };
    const old = JSON.parse(row.result_json);
    old.lineItems.forEach((li: { companyBenefitId?: string }) => { delete li.companyBenefitId; });
    db.prepare("UPDATE check_results SET result_json = ? WHERE id = ?").run(JSON.stringify(old), row.id);
  }
  const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
  (draft.body.config as CompanyPolicy).benefits.find(b => b.id === "dental")!.coveredExpenseTypes = ["book"];
  expect((await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(draft.body.config)).status).toBe(200);
  expect((await testRequest(app).post(`/api/policies/company/versions/${draft.body.id}/activate`)).status).toBe(200);
  for (let n = 0; n < 2; n++) {
    const result = await confirm(app, id);
    expect(result.companyPaysSen).toBe(60000);
    expect(result.lineItems.map((li: { companySen: number }) => li.companySen)).toEqual([30000, 30000]);
    expect(activeClaims(id, "company")).toEqual(before.map(c => ({ ...c, status: c.id === dental.id ? status === "paid" ? "paid" : "submitted" : "pending" })));
  }
});
