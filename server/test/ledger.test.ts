import { describe, expect, it, afterAll, beforeEach } from "vitest";
import type { Express } from "express";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { db } from "../src/db/index.js";
import { activeClaims, confirm, example, memberId, uploadOne } from "./receiptApi.js";

/**
 * Smart Ledger: a hand-added entry (no receipt file) has "possible" tax relief until its
 * receipt is attached. Possible relief never uses up pool limits or counts as tax saved.
 */
const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

const entry = (expenseType: string, amountSen: number) => ({
  documentType: "receipt",
  merchantName: "Klinik Kanak-Kanak Demo",
  date: "2026-11-03",
  patientMemberId: memberId("Aina"),
  totalSen: amountSen,
  lineItems: [{ description: expenseType, quantity: 1, unitPriceSen: amountSen, amountSen, expenseType, flags: {} }],
});

async function quickAdd(a: Express, body: object): Promise<number> {
  const res = await testRequest(a).post("/api/receipts/manual").send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect(res.body.status, JSON.stringify(res.body.reviewIssues)).toBe("ready");
  return res.body.id as number;
}

const get = async (url: string) => (await testRequest(app).get(url)).body;
const medicalPool = async () =>
  (await get("/api/balances")).tax.pools.find((p: { poolCode: string }) => p.poolCode === "MEDICAL_SELF_FAMILY");
const missingIds = async () => (await get("/api/receipts?missingReceipt=1")).receipts.map((r: { id: number }) => r.id);

describe("Smart Ledger", () => {
  it("Quick add creates a filled entry in one call, and its relief is only possible", async () => {
    const summaryBefore = await get("/api/summary");
    const poolBefore = await medicalPool();

    const id = await quickAdd(app, entry("vaccination", 25000));
    const relief = (await confirm(app, id)).reliefSen as number;
    expect(relief).toBeGreaterThan(0);

    expect((await get(`/api/receipts/${id}`)).reliefStatus).toBe("possible");
    const summary = await get("/api/summary");
    expect(summary.possibleReliefSen - summaryBefore.possibleReliefSen).toBe(relief);
    expect(summary.missingReceiptsCount - summaryBefore.missingReceiptsCount).toBe(1);
    expect(summary.reliefSen).toBe(summaryBefore.reliefSen);
    expect(summary.estTaxSavedSen).toBe(summaryBefore.estTaxSavedSen);

    const pool = await medicalPool();
    expect(pool.possibleSen - poolBefore.possibleSen).toBe(relief);
    expect(pool.usedSen).toBe(poolBefore.usedSen);
    expect(await missingIds()).toContain(id);
  });

  it("possible relief does not use up a sub-limit: a real receipt after it gets its full relief", async () => {
    // RM1,000 hand-added dental: the company pays its RM300 family limit, RM700 is possible relief.
    await confirm(app, await quickAdd(app, entry("dental_routine", 100000)));

    // The RM480 dental receipt then gets no company money, so all RM480 is relief. If the
    // possible RM700 counted against the RM1,000 dental sub-limit, only RM300 would be left.
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    expect((await confirm(app, id)).reliefSen).toBe(48000);
  });

  it("attaching the receipt confirms the relief and lets the claim be submitted", async () => {
    // RM500 dental: the company pays RM300, RM200 is relief.
    const id = await quickAdd(app, entry("dental_routine", 50000));
    const relief = (await confirm(app, id)).reliefSen as number;
    expect(relief).toBe(20000);
    const [claim] = activeClaims(id, "company");

    const blocked = await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("receipt_required");

    const reliefBefore = (await get("/api/summary")).reliefSen;
    const attached = await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("06-gym-membership-aina.png"));
    expect(attached.status, JSON.stringify(attached.body)).toBe(200);
    expect(attached.body.reliefStatus).toBe("confirmed");
    expect(attached.body.fileUrl).toBeTruthy();
    expect(attached.body.totalSen).toBe(50000); // the typed fields stay
    expect((await get("/api/summary")).reliefSen - reliefBefore).toBe(relief);
    expect(await missingIds()).not.toContain(id);

    expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" })).status).toBe(200);

    const again = await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("07-laptop-aina.png"));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_has_receipt");
  });

  it("attaching a file that was already uploaded is refused as a duplicate", async () => {
    const uploaded = await uploadOne(app, example("01-dental-aina-rm480.png"));
    const id = await quickAdd(app, entry("dental_routine", 20000));
    const res = await testRequest(app).post(`/api/receipts/${id}/attach`).attach("file", example("01-dental-aina-rm480.png"));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "duplicate", details: { duplicateOf: uploaded } });
  });

  it("an entry with no relief is not relevant and is not listed as missing a receipt", async () => {
    const id = await quickAdd(app, entry("supplement", 5000));
    await confirm(app, id);
    expect((await get(`/api/receipts/${id}`)).reliefStatus).toBe("not_relevant");
    expect(await missingIds()).not.toContain(id);
  });

  it("Quick add with no body still creates a blank entry; a bad member creates nothing", async () => {
    const blank = await testRequest(app).post("/api/receipts/manual");
    expect(blank.status).toBe(201);
    expect(blank.body.status).toBe("needs_review");
    expect(blank.body.reliefStatus).toBeNull();

    const count = () => (db.prepare("SELECT COUNT(*) AS n FROM receipts").get() as { n: number }).n;
    const before = count();
    const bad = await testRequest(app).post("/api/receipts/manual").send({ ...entry("dental_routine", 20000), patientMemberId: 99999 });
    expect(bad.status).toBe(400);
    expect(count()).toBe(before);
  });
});
