import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, setupTestEnv, testRequest } from "./helpers.js";
import { activeClaims, confirm, example, LEGACY_DENTAL, memberId, upload, uploadOne } from "./receiptApi.js";
import { env, REPO_ROOT } from "../src/config/env.js";
import { resetDatabase, clearUploads } from "../src/scripts/reset.js";

/**
 * Regression tests for the backend review findings that are not already covered by a
 * dedicated test file. See docs/DECISIONS.md "Backend review coverage" for the full map.
 */
const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => {
  resetDatabase();
  clearUploads();
});

const EXAMPLES = readdirSync(path.dirname(example("x"))).sort();

async function checkAllExamples() {
  const batch = await upload(app, ...EXAMPLES.map(example));
  const ids = batch.items.map((i) => i.receiptId!);
  // The pharmacy receipt prints no patient name; the user picks Aina in review.
  const pharmacy = ids[EXAMPLES.indexOf("10-pharmacy-supplements.png")];
  const patched = await testRequest(app).patch(`/api/receipts/${pharmacy}`).send({ patientMemberId: memberId("Aina") });
  expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  const res = await testRequest(app).post("/api/receipts/confirm-all").send({ receiptIds: ids });
  expect(res.status).toBe(200);
  return res.body.results as {
    receiptId: number;
    ok: boolean;
    result: { totalSen: number; insurancePaysSen: number; companyPaysSen: number; outOfPocketSen: number; reliefSen: number };
  }[];
}

describe("backend review regressions", () => {
  it("three channels never pay the same ringgit twice: insurance + company + you = total", async () => {
    const results = await checkAllExamples();
    expect(results).toHaveLength(12);
    for (const r of results) {
      expect(r.ok).toBe(true);
      const { totalSen, insurancePaysSen, companyPaysSen, outOfPocketSen, reliefSen } = r.result;
      expect(insurancePaysSen + companyPaysSen + outOfPocketSen, `receipt ${r.receiptId}`).toBe(totalSen);
      expect(Math.min(insurancePaysSen, companyPaysSen, outOfPocketSen)).toBeGreaterThanOrEqual(0);
      // Tax relief only applies to what the user paid themselves.
      expect(reliefSen).toBeLessThanOrEqual(outOfPocketSen);
      // The saved claims agree with the result.
      const claims = activeClaims(r.receiptId);
      const sum = (ch: string) => claims.filter((c) => c.channel === ch).reduce((s, c) => s + c.amount_sen, 0);
      expect(sum("insurance")).toBe(insurancePaysSen);
      expect(sum("company")).toBe(companyPaysSen);
    }
  });

  it("a rejected claim frees its limit and stays visible in the claims list", async () => {
    const dental = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, dental);
    const [claim] = activeClaims(dental, "company");
    expect(claim.amount_sen).toBe(30000);

    expect((await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "submitted" })).status).toBe(200);
    const rejected = await testRequest(app).patch(`/api/claims/${claim.id}`).send({ status: "rejected", rejectedReason: "Missing referral" });
    expect(rejected.status).toBe(200);

    // Visible by default, with its reason.
    const list = await testRequest(app).get("/api/claims");
    const row = (list.body as { id: number; status: string; rejectedReason: string | null }[]).find((c) => c.id === claim.id);
    expect(row?.status).toBe("rejected");
    expect(row?.rejectedReason).toBe("Missing referral");

    // The family dental pool is free again: the next dental receipt gets the full RM180.
    const second = await uploadOne(app, LEGACY_DENTAL);
    const result = await confirm(app, second);
    expect(result.companyPaysSen).toBe(18000);
  });

  it("no API response contains a file-system path or a storage name", async () => {
    await checkAllExamples();
    const receipts = await testRequest(app).get("/api/receipts");
    const firstId = receipts.body.receipts[0].id as number;
    const urls = [
      "/api/receipts",
      `/api/receipts/${firstId}`,
      "/api/claims",
      "/api/tax-relief?ya=2026",
      "/api/balances",
      "/api/reminders",
      "/api/summary",
      "/api/profile",
      "/api/examples/receipts",
      "/api/policies/company",
      "/api/policies/insurance",
      "/api/policies/company/versions",
      "/api/ai/status",
    ];
    const asPosix = (p: string) => p.split(path.sep).join("/");
    const forbidden = [env.JIMATKU_UPLOAD_DIR, REPO_ROOT, asPosix(env.JIMATKU_UPLOAD_DIR), asPosix(REPO_ROOT), "storage_name", "storageName", "server/data"];
    for (const url of urls) {
      const res = await testRequest(app).get(url);
      expect(res.status, url).toBe(200);
      const text = JSON.stringify(res.body);
      // Compare in JSON-escaped form, so Windows backslashes match too.
      for (const f of forbidden) expect(text.includes(JSON.stringify(f).slice(1, -1)), `${url} contains "${f}"`).toBe(false);
      expect(/[A-Za-z]:\\/.test(text), `${url} contains a Windows path`).toBe(false);
    }
  });
});
