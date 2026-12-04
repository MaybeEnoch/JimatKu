import { describe, expect, it, afterAll, beforeEach } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { confirm, example, LEGACY_DENTAL, upload, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

describe("receipts checked one after another share pools", () => {
  it("laptop 07 uses the Flexi and lifestyle limits, so bookstore 08 is limit_reached", async () => {
    const laptop = await uploadOne(app, example("07-laptop-aina.png"));
    const books = await uploadOne(app, example("08-bookstore-family.png"));
    const first = await confirm(app, laptop);
    expect(first.companyPaysSen).toBe(80000);
    expect(first.reliefSen).toBe(250000);

    const second = await confirm(app, books);
    expect(second.channels.company.status).toBe("limit_reached");
    expect(second.channels.company.amountSen).toBe(0);
    expect(second.outOfPocketSen).toBe(21210);
    expect(second.channels.tax.status).toBe("limit_reached");
    expect(second.channels.tax.reliefSen).toBe(0);
  });

  it("uploading the same file twice reports duplicateOf the first receipt", async () => {
    const first = await uploadOne(app, example("01-dental-aina-rm480.png"));
    const again = await upload(app, example("01-dental-aina-rm480.png"));
    expect(again.items[0]).toMatchObject({ status: "duplicate", duplicateOf: first });
    const list = await testRequest(app).get("/api/receipts");
    expect(list.body.receipts).toHaveLength(1);
  });

  it("dental 01 then the legacy RM180 dental receipt: RM300 then RM0 (limit_reached)", async () => {
    const big = await uploadOne(app, example("01-dental-aina-rm480.png"));
    const legacy = await uploadOne(app, LEGACY_DENTAL);
    expect((await confirm(app, big)).channels.company).toMatchObject({ status: "claimable", amountSen: 30000 });
    const second = await confirm(app, legacy);
    expect(second.channels.company).toMatchObject({ status: "limit_reached", amountSen: 0 });

    const balances = await testRequest(app).get("/api/balances");
    const dental = balances.body.company.find((b: { benefitId: string }) => b.benefitId === "dental");
    expect(dental).toMatchObject({ usedSen: 30000, remainingSen: 0 });
  });
});
