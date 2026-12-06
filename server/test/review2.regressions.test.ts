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
