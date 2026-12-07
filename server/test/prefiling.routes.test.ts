import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestApp, setupTestEnv } from "./helpers.js";
import { db } from "../src/db/index.js";
import { DEFAULT_USER_ID } from "../src/db/seed.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

let fileSeq = 0;
function fileRow(): string {
  fileSeq += 1;
  const id = `testfile${fileSeq}`;
  db.prepare(
    `INSERT INTO files (id, user_id, original_name, mime, size_bytes, sha256, storage_name, purpose)
     VALUES (?, ?, 'ea.png', 'image/png', 10, ?, ?, 'receipt')`
  ).run(id, DEFAULT_USER_ID, `sha${fileSeq}`, `store${fileSeq}`);
  return id;
}

function addReceipt(opts: { date?: string; merchant?: string; totalSen?: number; fileId?: string | null; receiptNo?: string | null; status?: string }): number {
  const info = db
    .prepare(
      `INSERT INTO receipts (user_id, status, merchant_name, receipt_no, receipt_date, total_sen, file_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(DEFAULT_USER_ID, opts.status ?? "checked", opts.merchant ?? "Test Merchant", opts.receiptNo ?? null, opts.date ?? "2026-03-10", opts.totalSen ?? 10000, opts.fileId === undefined ? fileRow() : opts.fileId);
  const receiptId = Number(info.lastInsertRowid);
  db.prepare(`INSERT INTO claims (user_id, receipt_id, channel, benefit_id, period_key, pool_key, amount_sen, status)
    VALUES (?, ?, 'company', 'benefit', 'p', 'k', ?, 'pending')`).run(DEFAULT_USER_ID, receiptId, opts.totalSen ?? 10000);
  return receiptId;
}

function addRelief(receiptId: number, itemCode = "MED_DENTAL", amountSen = 14000): number {
  const info = db
    .prepare(
      `INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status)
       VALUES (?, ?, 2026, 'MEDICAL_SELF_FAMILY', ?, ?, 'kept')`
    )
    .run(DEFAULT_USER_ID, receiptId, itemCode, amountSen);
  return info.lastInsertRowid as number;
}

beforeEach(() => {
  db.prepare("DELETE FROM tax_relief_records").run();
  db.prepare("DELETE FROM claims").run();
  db.prepare("DELETE FROM receipt_line_items").run();
  db.prepare("DELETE FROM receipts").run();
});

describe("GET /api/audit/prefiling", () => {
  it("passes when there is nothing to flag", async () => {
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(res.body.checksPassed).toBe(true);
    expect(res.body.greenTick).toBe(true);
    expect(res.body.openFindings).toEqual([]);
  });

  it("R1: claimed relief with no receipt attached (high)", async () => {
    const id = addReceipt({ fileId: null });
    addRelief(id);
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r1 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R1");
    expect(r1).toBeTruthy();
    expect(r1.severity).toBe("high");
    expect(r1.targetId).toBe(id);
    expect(res.body.greenTick).toBe(false);
  });

  it("R2: dental relief over the RM1,000 sub-limit", async () => {
    const a = addReceipt({ fileId: fileRow() });
    const b = addReceipt({ fileId: fileRow() });
    addRelief(a, "MED_DENTAL", 80000);
    addRelief(b, "MED_DENTAL", 60000); // total RM1,400 > RM1,000
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r2 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R2");
    expect(r2).toBeTruthy();
    expect(r2.severity).toBe("medium");
    // R1 must NOT fire: both have files.
    expect(res.body.openFindings.some((f: { rule: string }) => f.rule === "R1")).toBe(false);
  });

  it("R3: reimbursed (paid company claim) counted again as relief (high)", async () => {
    const id = addReceipt({ fileId: fileRow(), totalSen: 45000 });
    addRelief(id, "MED_DENTAL", 45000);
    db.prepare("DELETE FROM claims WHERE receipt_id = ?").run(id);
    db.prepare(
      `INSERT INTO claims (user_id, receipt_id, channel, benefit_id, period_key, pool_key, amount_sen, status)
       VALUES (?, ?, 'company', 'benefit', 'p', 'k', 30000, 'paid')`
    ).run(DEFAULT_USER_ID, id);
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r3 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R3");
    expect(r3).toBeTruthy();
    expect(r3.severity).toBe("high");
    expect(res.body.greenTick).toBe(false);
  });

  it("R4: receipt dated outside the tax year", async () => {
    const id = addReceipt({ fileId: fileRow(), date: "2025-12-31" });
    addRelief(id);
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r4 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R4");
    expect(r4).toBeTruthy();
    expect(r4.values.date).toBe("2025-12-31");
  });

  it("R5: two receipts with same merchant+date+total flagged as duplicates", async () => {
    addReceipt({ merchant: "Same Clinic", date: "2026-05-05", totalSen: 20000, fileId: fileRow() });
    addReceipt({ merchant: "Same Clinic", date: "2026-05-05", totalSen: 20000, fileId: fileRow() });
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r5 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R5");
    expect(r5).toBeTruthy();
    expect(r5.severity).toBe("low");
    // All unresolved findings require attention
    expect(res.body.greenTick).toBe(false);
  });

  it("R6: cosmetic dental line item is not eligible", async () => {
    const id = addReceipt({ fileId: fileRow() });
    db.prepare(
      `INSERT INTO receipt_line_items (receipt_id, position, description, quantity, unit_price_sen, amount_sen, expense_type, flags_json)
       VALUES (?, 1, 'Teeth whitening', 1, 50000, 50000, 'dental_cosmetic', '{"cosmetic":true}')`
    ).run(id);
    const res = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r6 = res.body.openFindings.find((f: { rule: string }) => f.rule === "R6");
    expect(r6).toBeTruthy();
    expect(r6.values.item).toBe("dental_cosmetic");
  });

  it("dismissed findings no longer block the tick and can be restored", async () => {
    const id = addReceipt({ fileId: null });
    addRelief(id);
    const first = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const finding = first.body.openFindings.find((f: { rule: string }) => f.rule === "R1");
    await request(app).post(`/api/audit/prefiling/${encodeURIComponent(finding.findingId)}/dismiss`).expect(200);
    const after = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(after.body.openFindings).toEqual([]);
    expect(after.body.pendingFindings).toEqual([]);
    expect(after.body.dismissedCount).toBe(1);
    expect(after.body.greenTick).toBe(false);
    await request(app).post(`/api/audit/prefiling/${encodeURIComponent(finding.findingId)}/restore`).expect(200);
    const restored = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(restored.body.greenTick).toBe(false);
  });

  it("deferred evidence stays pending and does not imply readiness", async () => {
    const id = addReceipt({ fileId: null });
    addRelief(id);
    const first = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(first.body.greenTick).toBe(false); // R1 is high
    const finding = first.body.openFindings.find((f: { rule: string }) => f.rule === "R1");
    await request(app).post(`/api/audit/prefiling/${encodeURIComponent(finding.findingId)}/later`).expect(200);
    const after = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(after.body.openFindings).toEqual([]); // no longer blocking
    expect(after.body.pendingFindings).toHaveLength(1);
    expect(after.body.pendingCount).toBe(1);
    expect(after.body.greenTick).toBe(false); // pending still requires attention
    // restore clears the later state too
    await request(app).post(`/api/audit/prefiling/${encodeURIComponent(finding.findingId)}/restore`).expect(200);
    const restored = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    expect(restored.body.greenTick).toBe(false);
  });
});

describe("claim packs (报账)", () => {
  it("creates a pack from picked receipts, exports CSV and printable HTML, tracks status", async () => {
    const a = addReceipt({ merchant: "Clinic A", date: "2026-04-01", totalSen: 12000, fileId: fileRow() });
    const b = addReceipt({ merchant: "Clinic B", date: "2026-04-20", totalSen: 8000, fileId: fileRow() });
    const created = await request(app)
      .post("/api/claim-packs")
      .send({ title: "April medical", receiptIds: [a, b] })
      .expect(201);
    expect(created.body.pack.totalSen).toBe(20000);
    expect(created.body.pack.receiptsCount).toBe(2);
    expect(created.body.pack.status).toBe("draft");
    expect(created.body.pack.fromDate).toBe("2026-04-01");
    expect(created.body.pack.toDate).toBe("2026-04-20");
    const packId = created.body.pack.id;

    const csv = await request(app).get(`/api/claim-packs/${packId}/export?format=csv`).expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Clinic A");
    expect(csv.text).toContain("120.00");

    const html = await request(app).get(`/api/claim-packs/${packId}/export`).expect(200);
    expect(html.headers["content-type"]).toContain("text/html");
    expect(html.text).toContain("Total to claim: RM 200.00");
    expect(html.text).toContain("not MyTax");

    // Status transitions: draft → submitted → paid.
    await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "submitted" }).expect(200);
    const paid = await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "paid" }).expect(200);
    expect(paid.body.pack.status).toBe("paid");
  });

  it("paying a pack preserves valid residual relief", async () => {
    const id = addReceipt({ merchant: "Dental", date: "2026-06-01", totalSen: 45000, fileId: fileRow() });
    addRelief(id, "MED_DENTAL", 15000);
    // pending company claim on this receipt
    db.prepare("DELETE FROM claims WHERE receipt_id = ?").run(id);
    db.prepare(
      `INSERT INTO claims (user_id, receipt_id, channel, benefit_id, period_key, pool_key, amount_sen, status)
       VALUES (?, ?, 'company', 'benefit', 'p', 'k', 30000, 'pending')`
    ).run(DEFAULT_USER_ID, id);
    const created = await request(app).post("/api/claim-packs").send({ title: "Dental claim", receiptIds: [id] }).expect(201);
    await request(app).patch(`/api/claim-packs/${created.body.pack.id}`).send({ status: "submitted" }).expect(200);
    await request(app).patch(`/api/claim-packs/${created.body.pack.id}`).send({ status: "paid" }).expect(200);

    const audit = await request(app).get("/api/audit/prefiling?ya=2026").expect(200);
    const r3 = audit.body.openFindings.find((f: { rule: string }) => f.rule === "R3");
    expect(r3).toBeUndefined();
    expect(audit.body.greenTick).toBe(true);
  });

  it("rejects packs with unknown receipts and locks non-draft packs from deletion", async () => {
    await request(app).post("/api/claim-packs").send({ title: "Bad", receiptIds: [9999] }).expect(400);
    const a = addReceipt({ merchant: "X", totalSen: 100, fileId: fileRow() });
    const created = await request(app).post("/api/claim-packs").send({ title: "Locked", receiptIds: [a] }).expect(201);
    await request(app).patch(`/api/claim-packs/${created.body.pack.id}`).send({ status: "submitted" }).expect(200);
    await request(app).delete(`/api/claim-packs/${created.body.pack.id}`).expect(400);
  });
});

it("reopens dismissed findings when relief changes and blocks step completion", async () => {
  const id = addReceipt({ fileId: null });
  const relief = addRelief(id, "MED_DENTAL", 1000);
  const first = await request(app).get("/api/audit/prefiling?ya=2026");
  const finding = first.body.openFindings.find((f: { rule: string }) => f.rule === "R1");
  await request(app).post(`/api/audit/prefiling/${finding.findingId}/dismiss?ya=2026`).expect(200);
  await request(app).post("/api/progress").send({ step: 6 }).expect(400);
  db.prepare("UPDATE tax_relief_records SET amount_sen = 2000 WHERE id = ?").run(relief);
  const after = await request(app).get("/api/audit/prefiling?ya=2026");
  expect(after.body.openFindings.some((f: { rule: string }) => f.rule === "R1")).toBe(true);
});

it("packs claim amounts, rejects reversals and links PDF evidence", async () => {
  const file = fileRow();
  db.prepare("UPDATE files SET mime = 'application/pdf' WHERE id = ?").run(file);
  const id = addReceipt({ totalSen: 48000, fileId: file });
  db.prepare("UPDATE claims SET amount_sen = 30000 WHERE receipt_id = ?").run(id);
  const created = await request(app).post("/api/claim-packs").send({ title: "Dental", receiptIds: [id] }).expect(201);
  const packId = created.body.pack.id;
  expect(created.body.pack.totalSen).toBe(30000);
  const html = await request(app).get(`/api/claim-packs/${packId}/export`);
  expect(html.text).toContain("Total to claim: RM 300.00");
  expect(html.text).toContain("Open original PDF");
  expect(html.text).not.toContain('<img class="receipt"');
  await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "paid" }).expect(400);
  await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "submitted" }).expect(200);
  expect((db.prepare("SELECT status FROM claims WHERE receipt_id = ?").get(id) as { status: string }).status).toBe("submitted");
  await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "paid" }).expect(200);
  await request(app).patch(`/api/claim-packs/${packId}`).send({ status: "draft" }).expect(400);
  await request(app).delete(`/api/claim-packs/${packId}`).expect(400);
});
