import { afterAll, beforeEach, expect, it } from "vitest";
import request from "supertest";
import { createTestApp, setupTestEnv } from "./helpers.js";
import { db } from "../src/db/index.js";
import { uploadOne, example, confirm } from "./receiptApi.js";
import { taxSaving } from "../src/services/taxSavings.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(async () => { await request(app).post("/api/dev/reset").expect(200); });

it("uses the confirmed EA on existing receipt screens and annual totals", async () => {
  const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
  const initial = await confirm(app, id);
  expect(initial.estTaxSavedSen).toBe(3420);
  await request(app).post("/api/ea/confirm").send({ ya: 2026, extraction: {
    employerName: "Acme", grossSalarySen: 5400000, epfEmployeeSen: 594000, pcbPaidSen: 120000,
  }}).expect(201);
  const receipt = await request(app).get(`/api/receipts/${id}`).expect(200);
  expect(receipt.body.currentCheck.estTaxSavedSen).toBe(1080);
  const summary = await request(app).get("/api/summary?year=2026").expect(200);
  expect(summary.body.estTaxSavedSen).toBe(1080);
  const sheet = await request(app).get("/api/tax/cheatsheet").expect(200);
  expect(sheet.body.amountSen).toBe(25080);
  expect(taxSaving(2026, 18000)).toBe(1080);
});

it("does not use another year's EA or silently calculate unsupported years", async () => {
  await request(app).post("/api/ea/confirm").send({ ya: 2025, extraction: { employerName: "Old", grossSalarySen: 9000000 } }).expect(400);
  db.prepare("INSERT INTO ea_records (user_id, ya, source, employer_name, gross_salary_sen) VALUES (1, 2025, 'manual', 'Old', 9000000)").run();
  const sheet = await request(app).get("/api/tax/cheatsheet").expect(200);
  expect(sheet.body.hasEa).toBe(false);
  await request(app).get("/api/tax/cheatsheet?ya=2025").expect(422);
  const statement = await request(app).get("/api/statements/monthly?m=2026-12").expect(200);
  expect(statement.body.incomeSen).toBe(0);
});

it("supports signed debits and rejects credits, with duplicates caught at preview and confirmation", async () => {
  const body = { fileName: "bank.csv", csv: "Date,Merchant,Amount\n2026-11-01,Cafe,-10\n2026-11-01,Cafe,-10\n2026-11-02,Salary,1000", map: {
    dateColumn: "Date", descriptionColumn: "Merchant", amountColumn: "Amount", amountSign: "negative_expenses",
  }};
  const preview = await request(app).post("/api/import/csv").send(body).expect(200);
  expect(preview.body.preview[0]).toMatchObject({ amountSen: 1000, valid: true, duplicate: false });
  expect(preview.body.preview[1].duplicate).toBe(true);
  expect(preview.body.preview[2].valid).toBe(false);
  const row = { date: "2026-11-01", description: "Cafe", amountSen: 1000, category: "food" };
  const imported = await request(app).post("/api/import/csv/confirm").send({ fileName: "bank.csv", rows: [row, row] }).expect(201);
  expect(imported.body.imported).toBe(1);
  const repeated = await request(app).post("/api/import/csv/confirm").send({ fileName: "bank.csv", rows: [row] }).expect(201);
  expect(repeated.body.imported).toBe(0);
  db.prepare("UPDATE receipts SET extraction_source = 'ai' WHERE merchant_name = 'Cafe'").run();
  const again = await request(app).post("/api/import/csv").send(body).expect(200);
  expect(again.body.preview[0].duplicate).toBe(true);
});

it("counts rows imported to an account and skips ones already recorded", async () => {
  const { body } = await request(app).get("/api/accounts").expect(200);
  const row = { date: "2026-11-03", description: "Kopitiam", amountSen: 850, category: "food" };
  const send = () => request(app).post("/api/import/csv/confirm").send({ fileName: "bank.csv", accountId: body.accounts[0].id, rows: [row, row] }).expect(201);
  expect((await send()).body.imported).toBe(1);
  expect((await send()).body.imported).toBe(0);
});
