import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import type { Express } from "express";
import { testRequest } from "./helpers.js";
import { extractionIdle } from "../src/ai/extractReceipt.js";
import { db } from "../src/db/index.js";

const WEB_PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/public");
export const LEGACY_DENTAL = path.join(WEB_PUBLIC, "demo/dental-receipt.png");
export const example = (file: string) => path.join(WEB_PUBLIC, "examples/receipts", file);

/** Upload files in one batch and wait until the offline fallback has read them. */
export async function upload(app: Express, ...files: string[]) {
  let req = testRequest(app).post("/api/receipts/batch");
  for (const f of files) req = req.attach("files", f);
  const res = await req;
  expect(res.status).toBe(202);
  await extractionIdle();
  return res.body as { batchId: string; items: { receiptId?: number; status: string; duplicateOf?: number }[] };
}

/** Upload one file, wait for it to be read, and return its receipt id. */
export async function uploadOne(app: Express, file: string): Promise<number> {
  const body = await upload(app, file);
  const id = body.items[0].receiptId!;
  expect(id).toBeGreaterThan(0);
  return id;
}

export async function confirm(app: Express, id: number) {
  const res = await testRequest(app).post(`/api/receipts/${id}/confirm`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

export function memberId(name: string): number {
  return (db.prepare("SELECT id FROM family_members WHERE name LIKE ? ORDER BY id LIMIT 1").get(`${name}%`) as { id: number }).id;
}

export function activeClaims(receiptId: number, channel?: string) {
  return db
    .prepare(
      `SELECT id, channel, benefit_id, amount_sen, status FROM claims
        WHERE receipt_id = ? AND status IN ('pending','submitted','paid') ${channel ? "AND channel = ?" : ""} ORDER BY id`
    )
    .all(...(channel ? [receiptId, channel] : [receiptId])) as { id: number; channel: string; benefit_id: string | null; amount_sen: number; status: string }[];
}

/** A manually entered receipt for one line item, saved through the review form. */
export async function manualReceipt(
  app: Express,
  opts: { date: string; memberId: number; expenseType: string; amountSen: number; description?: string; merchant?: string }
): Promise<number> {
  const created = await testRequest(app).post("/api/receipts/manual");
  expect(created.status).toBe(201);
  const res = await testRequest(app)
    .patch(`/api/receipts/${created.body.id}`)
    .send({
      documentType: "receipt",
      merchantName: opts.merchant ?? "Test Merchant",
      date: opts.date,
      patientMemberId: opts.memberId,
      totalSen: opts.amountSen,
      lineItems: [
        {
          description: opts.description ?? opts.expenseType,
          quantity: 1,
          unitPriceSen: opts.amountSen,
          amountSen: opts.amountSen,
          expenseType: opts.expenseType,
          flags: {},
        },
      ],
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.status, JSON.stringify(res.body.reviewIssues)).toBe("ready");
  return created.body.id as number;
}
