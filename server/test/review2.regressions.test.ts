import { describe, expect, it, afterAll, beforeEach } from "vitest";
import type { Express } from "express";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, manualReceipt, memberId, uploadOne } from "./receiptApi.js";
import { db } from "../src/db/index.js";
import { activateVersion, getActiveVersion, insertDraftVersion } from "../src/services/policyStore.js";
import type { CompanyPolicy, InsurancePolicy } from "../src/config/policyTypes.js";

/**
 * Regression tests for the eight findings of the 2026-12-06 backend review
 * (BACKEND_REVIEW.md). Each test reproduces the review's scenario through the real
 * handlers and services and asserts the repaired behavior.
 */
const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => {
  resetDatabase();
  clearUploads();
});

const aid = () => memberId("Aina");

/** Activate a new policy version with `mutate` applied to a clone of the current config. */
function activateMutated(kind: "company" | "insurance", mutate: (c: CompanyPolicy | InsurancePolicy) => void): void {
  const current = structuredClone(getActiveVersion(kind)!.config) as CompanyPolicy | InsurancePolicy;
  mutate(current);
  const draft = insertDraftVersion(kind, current, "manual");
  activateVersion(kind, draft.id);
}

// ---------------------------------------------------------------------------
// Finding 1: an accepted items/total mismatch can no longer create money
// ---------------------------------------------------------------------------

describe("review finding 1: total mismatch", () => {
  it("confirming a receipt whose items exceed the total is refused until reconciled", async () => {
    // Manual entry, total RM100, one dental line item of RM1,000.
    const created = await testRequest(app).post("/api/receipts/manual");
    expect(created.status).toBe(201);
    const id = created.body.id as number;
    const patched = await testRequest(app).patch(`/api/receipts/${id}`).send({
      documentType: "receipt",
      merchantName: "Taming Sari Dental Clinic",
      date: "2026-11-20",
      patientMemberId: aid(),
      totalSen: 10000,
      lineItems: [{ description: "Scaling", quantity: 1, unitPriceSen: 100000, amountSen: 100000, expenseType: "dental_routine", flags: {} }],
      totalMismatchAccepted: true,
    });
    // Accepting the mismatch is not enough to make the receipt reviewable: money cannot be
    // allocated against amounts the receipt does not add up to.
    expect(patched.status).toBe(200);
    expect(patched.body.status).toBe("needs_review");
    const mismatchIssue = (patched.body.reviewIssues as { path: string }[]).find((i) => i.path === "totalSen");
    expect(mismatchIssue).toBeTruthy();

    const res = await testRequest(app).post(`/api/receipts/${id}/confirm`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("receipt_incomplete");
    // Nothing was allocated: no check, no claim.
    expect(activeClaims(id)).toHaveLength(0);

    // Reconcile (RM1,000 items, RM1,000 total): confirming now pays company RM300 only,
    // and the three amounts sum to the total.
    const fixed = await testRequest(app).patch(`/api/receipts/${id}`).send({ totalSen: 100000 });
    expect(fixed.body.status).toBe("ready");
    const result = await confirm(app, id);
    expect(result.insurancePaysSen).toBe(0);
    expect(result.companyPaysSen).toBe(30000);
    expect(result.outOfPocketSen).toBe(70000);
    expect(result.insurancePaysSen + result.companyPaysSen + result.outOfPocketSen).toBe(result.totalSen);
  });

  it("items below the total are also refused until reconciled", async () => {
    const created = await testRequest(app).post("/api/receipts/manual");
    const id = created.body.id as number;
    await testRequest(app).patch(`/api/receipts/${id}`).send({
      documentType: "receipt",
      merchantName: "Clinic Demo",
      date: "2026-11-20",
      patientMemberId: aid(),
      totalSen: 50000,
      lineItems: [{ description: "Consultation", quantity: 1, unitPriceSen: 30000, amountSen: 30000, expenseType: "gp_consultation", flags: { panelProvider: true } }],
      totalMismatchAccepted: true,
    });
    const res = await testRequest(app).post(`/api/receipts/${id}/confirm`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("receipt_incomplete");
  });
});

// ---------------------------------------------------------------------------
// Finding 2: re-opening a rejected claim after an edit
// ---------------------------------------------------------------------------

describe("review finding 2: re-opening a rejected claim", () => {
  it("refuses when the receipt was edited since the rejection, and re-checking restores a fresh amount", async () => {
    // 1. Confirm the RM480 dental receipt: company claim RM300.
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const claim = activeClaims(id, "company")[0];
    expect(claim.amount_sen).toBe(30000);

    // 2. Submit, then reject.
    expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" })).status).toBe(200);
    expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "rejected", rejectedReason: "wrong form" })).status).toBe(200);

    // 3. Correct the receipt to RM50; it goes back to ready with its claims cancelled.
    await testRequest(app).patch(`/api/receipts/${id}`).send({
      totalSen: 5000,
      lineItems: [{ description: "Scaling", quantity: 1, unitPriceSen: 5000, amountSen: 5000, expenseType: "dental_routine", flags: {} }],
    });

    // 4. Re-opening the old rejected claim is refused: the receipt needs a re-check first.
    const res = await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "pending" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("receipt_recheck_required");
    expect(activeClaims(id)).toHaveLength(0);

    // 5. After confirming the corrected receipt, a fresh RM50 claim exists (the old row
    //    stays rejected with its obsolete RM300).
    const result = await confirm(app, id);
    expect(result.companyPaysSen).toBe(5000);
    const fresh = activeClaims(id, "company");
    expect(fresh).toHaveLength(1);
    expect(fresh[0].amount_sen).toBe(5000);
    expect(fresh[0].id).not.toBe(claim.id);
    const old = db.prepare("SELECT status, amount_sen FROM claims WHERE id = ?").get(claim.id) as { status: string; amount_sen: number };
    expect(old).toMatchObject({ status: "rejected", amount_sen: 30000 });
  });

  it("a rejected claim on an unedited receipt re-opens atomically and is recomputed", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const claim = activeClaims(id, "company")[0];
    await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" });
    await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "rejected", rejectedReason: "x" });

    const res = await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "pending" });
    expect(res.status).toBe(200);
    // The re-open happens inside the re-check transaction: the amount was recomputed.
    const reopened = activeClaims(id, "company");
    expect(reopened).toHaveLength(1);
    expect(reopened[0]).toMatchObject({ id: claim.id, status: "pending", amount_sen: 30000 });
  });
});

// ---------------------------------------------------------------------------
// Finding 3: a policy change after submission cannot consume committed money
// ---------------------------------------------------------------------------

describe("review finding 3: committed money is reserved", () => {
  it("an increased insurance cap cannot consume the money the company claim already took", async () => {
    // 1. A GP receipt for RM160: insurance RM80 (per-visit cap RM100 less the 20% non-panel
    //    co-payment), company RM60 (non-panel per-visit cap).
    //    Fresh date so the 30-day insurance claim window is still open.
    const id = await manualReceipt(app, {
      date: "2026-11-15",
      memberId: memberId("Danish"),
      expenseType: "gp_consultation",
      amountSen: 16000,
      description: "GP consultation",
    });
    // A file is needed so the company claim can be submitted (submission guard).
    const fileAttached = await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("06-gym-membership-aina.png"));
    expect(fileAttached.status, JSON.stringify(fileAttached.body)).toBe(200);
    const first = await confirm(app, id);
    expect(first.insurancePaysSen).toBe(8000);
    expect(first.companyPaysSen).toBe(6000);
    expect(first.insurancePaysSen + first.companyPaysSen + first.outOfPocketSen).toBe(first.totalSen);

    // 2. Submit the company RM60 claim.
    const companyClaim = activeClaims(id, "company")[0];
    expect((await testRequest(app).patch(`/api/claims/${companyClaim.id}`).send({ status: "submitted" })).status).toBe(200);

    // 3. Activate an insurance version with the GP per-visit cap at RM200.
    activateMutated("insurance", (c) => {
      const policy = c as InsurancePolicy;
      const gp = policy.benefits.find((b) => b.id === "opd_gp")!;
      gp.limitSen = 20000;
    });

    // 4. Re-check: the new insurance allocation is capped at the room the submitted
    //    company claim left, so total commitments stay within RM160.
    const recheck = await testRequest(app).post(`/api/receipts/${id}/check`);
    expect(recheck.status).toBe(200);
    const result = recheck.body;
    expect(result.insurancePaysSen + result.companyPaysSen).toBeLessThanOrEqual(16000);
    expect(result.companyPaysSen).toBe(6000); // the submitted claim keeps its money
    expect(result.insurancePaysSen + result.companyPaysSen + result.outOfPocketSen).toBe(result.totalSen);

    // The persisted claims also stay within the receipt.
    const insurance = activeClaims(id, "insurance").reduce((s, c) => s + c.amount_sen, 0);
    const company = activeClaims(id, "company").reduce((s, c) => s + c.amount_sen, 0);
    expect(company).toBe(6000);
    expect(insurance + company).toBeLessThanOrEqual(16000);
  });
});

// ---------------------------------------------------------------------------
// Finding 4: unsubstantiated relief cannot be committed
// ---------------------------------------------------------------------------

describe("review finding 4: possible relief cannot be locked", () => {
  it("kept possible relief cannot exceed the confirmed cap after attaching a file", async () => {
    // 1. A book entry without a receipt for RM3,300: Flexi RM800, possible lifestyle relief RM2,500.
    const bookId = await manualReceipt(app, { date: "2026-11-03", memberId: aid(), expenseType: "book", amountSen: 330000 });
    const first = await confirm(app, bookId);
    expect(first.companyPaysSen).toBe(80000); // Flexi lifestyle RM800
    expect(first.reliefSen).toBe(250000); // possible lifestyle relief RM2,500

    // 2. Marking that possible relief kept is refused: it has no receipt file.
    const relief = (db.prepare("SELECT id FROM tax_relief_records WHERE receipt_id = ? AND status = 'planned'").all(bookId) as { id: number }[])[0];
    const refused = await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "kept" });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("receipt_required");

    // 3. Another file-backed book receipt for RM2,500 gets the full lifestyle relief.
    const realId = await manualReceipt(app, { date: "2026-11-10", memberId: aid(), expenseType: "book", amountSen: 250000 });
    const second = await confirm(app, realId);
    expect(second.reliefSen).toBe(250000);

    // 4. Attaching a file to the first entry: its relief is re-derived against the
    //    confirmed usage, so the lifestyle cap (RM2,500) is respected.
    const attached = await testRequest(app).post(`/api/receipts/${bookId}/attach`).attach("file", example("08-bookstore-family.png"));
    expect(attached.status, JSON.stringify(attached.body)).toBe(200);
    const balances = (await testRequest(app).get("/api/balances")).body.tax;
    const lifestyle = balances.pools.find((p: { poolCode: string }) => p.poolCode === "LIFESTYLE");
    expect(lifestyle.usedSen).toBeLessThanOrEqual(250000);
  });
});

// ---------------------------------------------------------------------------
// Finding 8 (fast here, uses the same fixtures): summary relief follows the records
// ---------------------------------------------------------------------------

describe("review finding 8: summary relief follows the current records", () => {
  it("cancelling a relief record updates the summary and the balances the same way", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    const result = await confirm(app, id);
    expect(result.reliefSen).toBeGreaterThan(0);

    const summaryBefore = (await testRequest(app).get("/api/summary")).body;
    expect(summaryBefore.reliefSen).toBe(result.reliefSen);

    const relief = (db.prepare("SELECT id FROM tax_relief_records WHERE receipt_id = ? AND status = 'planned'").all(id) as { id: number }[])[0];
    await testRequest(app).patch(`/api/tax-relief/${relief.id}`).send({ status: "cancelled" });

    const summary = (await testRequest(app).get("/api/summary")).body;
    const balances = (await testRequest(app).get("/api/balances")).body.tax;
    expect(summary.reliefSen).toBe(0);
    expect(summary.estTaxSavedSen).toBe(0);
    expect(summary.reliefSen).toBe(balances.reliefSen);
    expect(summary.estTaxSavedSen).toBe(balances.estTaxSavedSen);
  });
});

// ---------------------------------------------------------------------------
// Finding 5: a reset invalidates in-flight extraction work
// ---------------------------------------------------------------------------

describe("review finding 5: reset versus in-flight extraction", () => {
  it("a completion arriving after a reset cannot overwrite the new entry at the same id", async () => {
    // A receipt id that an old, still-running extraction would save into.
    const { saveExtraction } = await import("../src/services/receipts.js");
    const { db } = await import("../src/db/index.js");

    // 1. The "old" extraction was started for receipt 1 (uploaded, extracting).
    const user = (db.prepare("SELECT id FROM users").get() as { id: number }).id;
    db.prepare(`INSERT INTO receipts (id, user_id, status, total_sen) VALUES (1, ?, 'extracting', 0)`).run(user);

    // 2. The database is reset while the AI response is pending.
    resetDatabase();

    // 3. A new manual entry gets id 1 (integer primary keys are reused).
    const created = await testRequest(app).post("/api/receipts/manual").send({
      documentType: "receipt",
      merchantName: "New Bookshop",
      date: "2026-11-20",
      patientMemberId: aid(),
      totalSen: 5000,
      lineItems: [{ description: "Book", quantity: 1, unitPriceSen: 5000, amountSen: 5000, expenseType: "book", flags: {} }],
    });
    expect(created.status).toBe(201);
    expect(created.body.id).toBe(1);

    // 4. The old AI response completes with the dental example data.
    const { exampleReceipts } = await import("../src/ai/extractReceipt.js");
    const dental = structuredClone(exampleReceipts().find((e) => e.fileName.includes("01-dental"))!.extraction);
    let rejected = false;
    try {
      saveExtraction(1, dental, "ai", "test-model");
    } catch {
      rejected = true; // the entry is not in 'extracting': the stale job is discarded
    }
    expect(rejected).toBe(true);

    // The new entry is untouched.
    const row = db.prepare("SELECT merchant_name, total_sen, status FROM receipts WHERE id = 1").get() as
      | { merchant_name: string | null; total_sen: number; status: string }
      | undefined;
    expect(row).toMatchObject({ merchant_name: "New Bookshop", total_sen: 5000, status: "ready" });
  });
});

// ---------------------------------------------------------------------------
// Finding 6: a legacy v1 database is refused, not silently wiped
// ---------------------------------------------------------------------------

describe("review finding 6: legacy schema", () => {
  it("opening a v1 database fails loudly and keeps its data", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const Database = (await import("better-sqlite3")).default;
    const { openDatabase, closeDatabase } = await import("../src/db/index.js");

    const dir = mkdtempSync(path.join(os.tmpdir(), "jimatku-legacy-"));
    const dbPath = path.join(dir, "legacy.sqlite");
    const legacy = new Database(dbPath);
    // The v1 schema (commit 062f1c2) with one receipt in it.
    legacy.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, employer TEXT NOT NULL, insurance_plan TEXT NOT NULL, family_members TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), merchant TEXT NOT NULL, amount_sen INTEGER NOT NULL, receipt_date TEXT NOT NULL, category TEXT NOT NULL, patient TEXT NOT NULL);
      INSERT INTO users (name, employer, insurance_plan) VALUES ('Aina', 'Acme', 'MyHealth');
      INSERT INTO receipts (user_id, merchant, amount_sen, receipt_date, category, patient) VALUES (1, 'Klinik', 10000, '2026-06-01', 'dental', 'Aina');
    `);
    legacy.close();

    // Close the test singleton first: openDatabase must actually open the legacy file.
    closeDatabase();
    let error: unknown;
    try {
      openDatabase(dbPath);
    } catch (err) {
      error = err;
    }
    expect(error).toBeTruthy();
    expect((error as Error).message).toMatch(/old v1 prototype schema/i);

    // ...and the data is still there, untouched.
    const check = new Database(dbPath);
    expect((check.prepare("SELECT COUNT(*) AS n FROM receipts").get() as { n: number }).n).toBe(1);
    check.close();

    rmSync(dir, { recursive: true, force: true });
    // Drop the singleton the failed open never set, so the next test re-opens the test DB.
    closeDatabase();
  });
});
