import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { exampleReceipts } from "../src/ai/extractReceipt.js";
import { parseReceiptExtraction } from "../src/ai/normalizeReceipt.js";
import { saveExtraction } from "../src/services/receipts.js";
import { db } from "../src/db/index.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each(["date", "dischargeDate"])("cannot confirm an extracted future %s by acknowledging warnings", async (field) => {
  const created = await testRequest(app).post("/api/receipts/manual");
  expect(created.status).toBe(201);
  const id = created.body.id;
  db.prepare("UPDATE receipts SET status = 'extracting' WHERE id = ?").run(id);
  const raw = { ...structuredClone(exampleReceipts()[0].extraction), overallConfidence: 1, date: "2026-11-20", dischargeDate: null, warnings: [], [field]: "2026-12-20" };
  saveExtraction(id, parseReceiptExtraction(raw), "ai", "test");
  const reviewed = await testRequest(app).patch(`/api/receipts/${id}`).send({ acknowledgeWarnings: true });
  expect(reviewed.status).toBe(200);
  expect(reviewed.body.status).toBe("needs_review");
  expect(reviewed.body.reviewIssues).toContainEqual({ path: field, message: expect.stringContaining("future") });
  expect((await testRequest(app).post(`/api/receipts/${id}/confirm`)).status).toBe(422);

  // Entries marked ready by an older server must also be validated at confirmation.
  db.prepare("UPDATE receipts SET status = 'ready' WHERE id = ?").run(id);
  expect((await testRequest(app).post(`/api/receipts/${id}/confirm`)).status).toBe(422);
  const fixed = await testRequest(app).patch(`/api/receipts/${id}`).send({ [field]: "2026-11-20" });
  expect(fixed.status).toBe(200);
  expect(fixed.body.status).toBe("ready");
  expect((await testRequest(app).post(`/api/receipts/${id}/confirm`)).status).toBe(200);
});
