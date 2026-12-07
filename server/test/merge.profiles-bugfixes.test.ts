import { afterAll, expect, it } from "vitest";
import request from "supertest";
import { createTestApp, setupTestEnv } from "./helpers.js";
import { db } from "../src/db/index.js";
import { seedDemoProfile } from "../src/db/seed.js";
import { extractionIdle } from "../src/ai/extractReceipt.js";
import { example } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

it("combines profile selection with corrected tax savings, claim packs and CSV checks", async () => {
  const profileId = seedDemoProfile(db);
  const headers = { "X-Profile-Id": String(profileId) };
  const upload = await request(app).post("/api/receipts/batch").set(headers).attach("files", example("01-dental-aina-rm480.png")).expect(202);
  await extractionIdle();
  const id = upload.body.items[0].receiptId;
  await request(app).post(`/api/receipts/${id}/confirm`).set(headers).expect(200);
  await request(app).post("/api/ea/confirm").set(headers).send({ ya: 2026, extraction: {
    employerName: "Other employer", grossSalarySen: 5400000, epfEmployeeSen: 594000, pcbPaidSen: 120000,
  }}).expect(201);
  const receipt = await request(app).get(`/api/receipts/${id}`).set(headers).expect(200);
  expect(receipt.body.currentCheck.estTaxSavedSen).toBe(1080);
  expect((await request(app).get("/api/summary?year=2026").set(headers)).body.estTaxSavedSen).toBe(1080);
  expect((await request(app).get("/api/ea")).body.ea).toBeNull();
  expect((await request(app).get("/api/tax/cheatsheet").set(headers)).body.amountSen).toBe(25080);
  expect((await request(app).get("/api/tax/cheatsheet")).body.hasEa).toBe(false);
  expect((await request(app).get("/api/statements/monthly?m=2026-11").set(headers)).body.incomeSen).toBe(450000);
  expect((await request(app).get("/api/statements/monthly?m=2026-11")).body.incomeSen).toBe(0);

  await request(app).post("/api/claim-packs").send({ title: "Wrong profile", receiptIds: [id] }).expect(400);
  const pack = await request(app).post("/api/claim-packs").set(headers).send({ title: "Dental", receiptIds: [id] }).expect(201);
  expect(pack.body.pack.totalSen).toBe(30000);
  await request(app).get(`/api/claim-packs/${pack.body.pack.id}/export`).expect(404);
  await request(app).patch(`/api/claim-packs/${pack.body.pack.id}`).set(headers).send({ status: "submitted" }).expect(200);
  await request(app).patch(`/api/claim-packs/${pack.body.pack.id}`).set(headers).send({ status: "paid" }).expect(200);
  const audit = await request(app).get("/api/audit/prefiling?ya=2026").set(headers).expect(200);
  expect(audit.body.openFindings.some((f: { rule: string }) => f.rule === "R3")).toBe(false);

  const row = { date: "2026-11-01", description: "Cafe", amountSen: 1000, category: "food" };
  const body = { fileName: "bank.csv", rows: [row, row] };
  expect((await request(app).post("/api/import/csv/confirm").set(headers).send(body).expect(201)).body.imported).toBe(1);
  expect((await request(app).post("/api/import/csv/confirm").send(body).expect(201)).body.imported).toBe(1);
  expect((await request(app).post("/api/import/csv/confirm").set(headers).send(body).expect(201)).body.imported).toBe(0);
});

it("stores audit dismissals only for the selected profile and reopens changed evidence", async () => {
  const profileId = seedDemoProfile(db);
  const headers = { "X-Profile-Id": String(profileId) };
  const id = Number(db.prepare("INSERT INTO receipts (user_id, status, receipt_date, total_sen) VALUES (?, 'checked', '2026-11-01', 1000)").run(profileId).lastInsertRowid);
  db.prepare(`INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status)
    VALUES (?, ?, 2026, 'MEDICAL_SELF_FAMILY', 'MED_DENTAL', 1000, 'planned')`).run(profileId, id);
  const audit = await request(app).get("/api/audit/prefiling?ya=2026").set(headers).expect(200);
  const finding = audit.body.openFindings.find((f: { rule: string }) => f.rule === "R1");
  await request(app).post(`/api/audit/prefiling/${finding.findingId}/dismiss?ya=2026`).expect(400);
  await request(app).post(`/api/audit/prefiling/${finding.findingId}/dismiss?ya=2026`).set(headers).expect(200);
  expect((await request(app).get("/api/audit/prefiling?ya=2026").set(headers)).body.dismissedCount).toBe(1);
  db.prepare("UPDATE tax_relief_records SET amount_sen = 900 WHERE receipt_id = ?").run(id);
  expect((await request(app).get("/api/audit/prefiling?ya=2026").set(headers)).body.openFindings.some((f: { rule: string }) => f.rule === "R1")).toBe(true);
});
