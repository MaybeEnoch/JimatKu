import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { activeClaims, confirm, example, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

const dentalUsed = async () => {
  const res = await testRequest(app).get("/api/balances");
  return res.body.company.find((b: { benefitId: string }) => b.benefitId === "dental").usedSen as number;
};

describe("checking a receipt again", () => {
  it("keeps claim ids, locks submitted claims and re-opens rejected ones", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const before = activeClaims(id, "company");
    expect(before).toHaveLength(1);

    const again = await testRequest(app).post(`/api/receipts/${id}/check`);
    expect(again.status).toBe(200);
    expect(again.body.checkVersion).toBe(2);
    expect(activeClaims(id, "company")).toEqual(before);

    const claimId = before[0].id;
    expect((await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "submitted" })).status).toBe(200);
    const locked = await testRequest(app).post(`/api/receipts/${id}/check`);
    expect(locked.body.channels.company.status).toBe("locked");
    const claims = activeClaims(id, "company");
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ id: claimId, status: "submitted", amount_sen: 30000 });
    expect(await dentalUsed()).toBe(30000);

    expect((await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "rejected", rejectedReason: "missing form" })).status).toBe(200);
    expect(activeClaims(id, "company")).toHaveLength(0);
    expect(await dentalUsed()).toBe(0);

    const reopened = await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "pending" });
    expect(reopened.status).toBe(200);
    expect(activeClaims(id, "company")).toEqual([expect.objectContaining({ id: claimId, status: "pending", amount_sen: 30000 })]);
    expect(await dentalUsed()).toBe(30000);
  });
});

describe("re-opening a rejected claim after a re-check", () => {
  it("gives 409 claim_exists when a newer pending claim covers the same benefit", async () => {
    const { resetDatabase } = await import("../src/scripts/reset.js");
    resetDatabase();
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const claimId = activeClaims(id, "company")[0].id;
    await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "submitted" });
    await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "rejected", rejectedReason: "wrong form" });
    await testRequest(app).post(`/api/receipts/${id}/check`);
    const fresh = activeClaims(id, "company");
    expect(fresh).toHaveLength(1);
    expect(fresh[0].id).not.toBe(claimId);

    const res = await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "pending" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("claim_exists");
  });
});
