import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { createTestApp, setupTestEnv, testRequest } from "./helpers.js";
import { example } from "./receiptApi.js";
import { extractionIdle } from "../src/ai/extractReceipt.js";
import { db } from "../src/db/index.js";
import { env } from "../src/config/env.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

type BatchItem = { receiptId?: number; status: string };

async function uploadBuffer(buffer: Buffer, name: string, contentType: string): Promise<number> {
  const res = await testRequest(app).post("/api/receipts/batch").attach("files", buffer, { filename: name, contentType });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  await extractionIdle();
  const item = (res.body.items as BatchItem[])[0];
  expect(item.receiptId).toBeGreaterThan(0);
  return item.receiptId!;
}

const row = (id: number) =>
  db.prepare("SELECT status, extraction_source, error_code, error_message, merchant_name FROM receipts WHERE id = ?").get(id) as {
    status: string;
    extraction_source: string | null;
    error_code: string | null;
    error_message: string | null;
    merchant_name: string | null;
  };

describe("offline demo fallback (no API key)", () => {
  it("reports offline demo mode", async () => {
    const res = await testRequest(app).get("/api/ai/status");
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
    expect(res.body.fallbackEnabled).toBe(true);
  });

  it("matches an example by content, so a renamed file still gets its saved reading", async () => {
    const bytes = readFileSync(example("01-dental-aina-rm480.png"));
    const id = await uploadBuffer(bytes, "IMG_20261118_0931.png", "image/png");
    const r = row(id);
    expect(r.extraction_source).toBe("fallback");
    expect(["ready", "needs_review"]).toContain(r.status);
    expect(r.merchant_name).toBe("Taming Sari Dental Clinic");
  });

  it("does not match a file that differs by one byte, and explains how to continue", async () => {
    const bytes = Buffer.concat([readFileSync(example("02-gp-clinic-danish-fever.png")), Buffer.from([0])]);
    const id = await uploadBuffer(bytes, "02-gp-clinic-danish-fever.png", "image/png");
    const r = row(id);
    expect(r.status).toBe("failed");
    expect(r.extraction_source).not.toBe("fallback");
    expect(r.error_code).toBe("ai_not_configured");
    expect(r.error_message).toBe("ILMU AI is not configured. Add ILMU_API_KEY to server/.env, or enter the receipt manually.");
  });

  it("lets the user enter a receipt manually: blank review form, source 'manual'", async () => {
    const created = await testRequest(app).post("/api/receipts/manual");
    expect(created.status).toBe(201);
    const detail = await testRequest(app).get(`/api/receipts/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.extractionSource).toBe("manual");
    expect(detail.body.lineItems ?? []).toHaveLength(0);
    expect(detail.body.currentCheck ?? null).toBeNull();
  });

  it("POST /api/dev/reset deletes every uploaded file and receipt", async () => {
    expect(existsSync(env.JIMATKU_UPLOAD_DIR) && readdirSync(env.JIMATKU_UPLOAD_DIR).length).toBeGreaterThan(0);
    const res = await testRequest(app).post("/api/dev/reset");
    expect(res.status).toBe(200);
    expect(existsSync(env.JIMATKU_UPLOAD_DIR) ? readdirSync(env.JIMATKU_UPLOAD_DIR) : []).toHaveLength(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM receipts").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n).toBe(0);
  });
});
