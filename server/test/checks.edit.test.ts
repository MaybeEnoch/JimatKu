import { describe, expect, it, afterAll, beforeEach } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { activeClaims, confirm, example, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

const rm50Dental = {
  totalSen: 5000,
  lineItems: [{ description: "Scaling", quantity: 1, unitPriceSen: 5000, amountSen: 5000, expenseType: "dental_routine", flags: {} }],
};

describe("editing a checked receipt", () => {
  it("cancels the pending claim, goes back to ready, and re-checks to the new amount", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const oldClaim = activeClaims(id, "company")[0];

    const edited = await testRequest(app).patch(`/api/receipts/${id}`).send(rm50Dental);
    expect(edited.status).toBe(200);
    expect(edited.body.status).toBe("ready");
    expect(edited.body.currentCheck).toBeNull();
    expect(activeClaims(id)).toHaveLength(0);

    const result = await confirm(app, id);
    expect(result.channels.company).toMatchObject({ status: "claimable", amountSen: 5000 });
    const claims = activeClaims(id, "company");
    expect(claims).toHaveLength(1);
    expect(claims[0].id).not.toBe(oldClaim.id);
  });

  it("refuses edits once a claim is submitted", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await confirm(app, id);
    const claimId = activeClaims(id, "company")[0].id;
    await testRequest(app).patch(`/api/claims/${claimId}`).send({ status: "submitted" });
    const res = await testRequest(app).patch(`/api/receipts/${id}`).send(rm50Dental);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("receipt_locked");
  });
});
