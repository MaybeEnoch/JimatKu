import { describe, expect, it, afterAll, beforeEach } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { db } from "../src/db/index.js";
import { resetDatabase } from "../src/scripts/reset.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

function insertPendingClaim(): number {
  // Minimal receipt + claim rows to drive the state machine.
  const user = db.prepare("SELECT id FROM users").get() as { id: number };
  const member = db.prepare("SELECT id FROM family_members LIMIT 1").get() as { id: number };
  // An uploaded receipt: claims from entries without a receipt file can't be submitted.
  db.prepare(
    `INSERT OR IGNORE INTO files (id, user_id, original_name, mime, size_bytes, sha256, storage_name, purpose)
     VALUES ('test-receipt-file', ?, 'receipt.png', 'image/png', 1, 'test', 'test-receipt-file', 'receipt')`
  ).run(user.id);
  const r = db
    .prepare(
      `INSERT INTO receipts (user_id, status, total_sen, receipt_date, merchant_name, file_id)
       VALUES (?, 'ready', 30000, '2026-06-01', 'Contoh Dental Clinic', 'test-receipt-file')`
    )
    .run(user.id);
  const receiptId = Number(r.lastInsertRowid);
  const c = db
    .prepare(
      `INSERT INTO claims (user_id, receipt_id, channel, benefit_id, period_key, pool_key, member_id, amount_sen, status, deadline)
       VALUES (?, ?, 'company', 'dental', 'company:2026-01-01..2026-12-31', 'company:dental:family', ?, 30000, 'pending', '2027-01-15')`
    )
    .run(user.id, receiptId, member.id);
  return Number(c.lastInsertRowid);
}

describe("claim state machine", () => {
  it("pending -> submitted -> paid works, bad transitions give 409", async () => {
    const id = insertPendingClaim();

    // pending -> submitted
    const submitted = await testRequest(app).patch(`/api/claims/${id}`).send({ status: "submitted" });
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe("submitted");
    expect(submitted.body.submittedAt).toBeTruthy();

    // submitted -> pending is invalid
    const back = await testRequest(app).patch(`/api/claims/${id}`).send({ status: "pending" });
    expect(back.status).toBe(409);
    expect(back.body.error.code).toBe("invalid_transition");

    // listing includes the submitted claim
    const listedWhileSubmitted = await testRequest(app).get("/api/claims");
    expect(listedWhileSubmitted.body.map((c: { status: string }) => c.status)).toContain("submitted");

    // submitted -> paid
    const paid = await testRequest(app).patch(`/api/claims/${id}`).send({ status: "paid" });
    expect(paid.status).toBe(200);
    expect(paid.body.paidAt).toBeTruthy();

    // paid -> rejected is invalid
    const rejected = await testRequest(app).patch(`/api/claims/${id}`).send({ status: "rejected" });
    expect(rejected.status).toBe(409);

    // listing includes paid claims
    const list = await testRequest(app).get("/api/claims");
    expect(list.status).toBe(200);
    const statuses = list.body.map((c: { status: string }) => c.status);
    expect(statuses).toContain("paid");
    expect(list.body[0].amountSen).toBeTypeOf("number");
    expect(list.body[0].merchantName).toBe("Contoh Dental Clinic");
    expect(list.body[0].daysLeft).toBeTypeOf("number");
  });

  it("filters by status and channel", async () => {
    const res = await testRequest(app).get("/api/claims?status=pending&channel=company");
    expect(res.status).toBe(200);
    for (const c of res.body) {
      expect(c.status).toBe("pending");
      expect(c.channel).toBe("company");
    }
  });

  it("404 for unknown claims", async () => {
    const res = await testRequest(app).patch("/api/claims/99999").send({ status: "submitted" });
    expect(res.status).toBe(404);
  });
});

describe("tax relief records", () => {
  it("planned -> kept -> filed, bad transitions 409", async () => {
    const user = db.prepare("SELECT id FROM users").get() as { id: number };
    // A file-backed receipt: unsubstantiated relief can no longer be committed (see the
    // next test), so this fixture needs a file to exercise the kept -> filed path.
    db.prepare(
      `INSERT OR IGNORE INTO files (id, user_id, original_name, mime, size_bytes, sha256, storage_name, purpose)
       VALUES ('test-relief-file', ?, 'receipt.png', 'image/png', 1, 'test-relief', 'test-relief-file', 'receipt')`
    ).run(user.id);
    const r = db
      .prepare(`INSERT INTO receipts (user_id, status, total_sen, file_id) VALUES (?, 'checked', 10000, 'test-relief-file')`)
      .run(user.id);
    const t = db
      .prepare(
        `INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status)
         VALUES (?, ?, 2026, 'MEDICAL', 'DENTAL', 10000, 'planned')`
      )
      .run(user.id, Number(r.lastInsertRowid));
    const id = Number(t.lastInsertRowid);

    const listed = await testRequest(app).get("/api/tax-relief?ya=2026");
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].amountSen).toBe(10000);

    const kept = await testRequest(app).patch(`/api/tax-relief/${id}`).send({ status: "kept" });
    expect(kept.status).toBe(200);
    const filed = await testRequest(app).patch(`/api/tax-relief/${id}`).send({ status: "filed" });
    expect(filed.status).toBe(200);
    const bad = await testRequest(app).patch(`/api/tax-relief/${id}`).send({ status: "planned" });
    expect(bad.status).toBe(409);
  });

  it("refuses to keep or file relief on an entry with no receipt file", async () => {
    const user = db.prepare("SELECT id FROM users").get() as { id: number };
    const r = db.prepare(`INSERT INTO receipts (user_id, status, total_sen) VALUES (?, 'checked', 10000)`).run(user.id);
    const t = db
      .prepare(
        `INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status)
         VALUES (?, ?, 2026, 'MEDICAL', 'DENTAL', 10000, 'planned')`
      )
      .run(user.id, Number(r.lastInsertRowid));
    const id = Number(t.lastInsertRowid);

    // planned -> kept is a valid transition, but the missing receipt file blocks it.
    const kept = await testRequest(app).patch(`/api/tax-relief/${id}`).send({ status: "kept" });
    expect(kept.status).toBe(409);
    expect(kept.body.error.code).toBe("receipt_required");
    // The record itself is untouched and can still be cancelled.
    expect((db.prepare("SELECT status FROM tax_relief_records WHERE id = ?").get(id) as { status: string }).status).toBe("planned");
    const cancelled = await testRequest(app).patch(`/api/tax-relief/${id}`).send({ status: "cancelled" });
    expect(cancelled.status).toBe(200);
  });
});
