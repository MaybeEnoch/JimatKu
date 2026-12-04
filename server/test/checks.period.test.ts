import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { activeClaims, confirm, manualReceipt, memberId } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("receipt dates and periods", () => {
  it("a 2025 dental receipt is out_of_period / other_year and leaves 2026 balances alone", async () => {
    const before = (await testRequest(app).get("/api/balances")).body;
    const id = await manualReceipt(app, { date: "2025-12-04", memberId: memberId("Aina"), expenseType: "dental_routine", amountSen: 20000 });
    const result = await confirm(app, id);
    expect(result.channels.company.status).toBe("out_of_period");
    expect(result.channels.tax.status).toBe("other_year");
    expect(result.companyPaysSen).toBe(0);
    expect(activeClaims(id, "company")).toHaveLength(0);
    expect((await testRequest(app).get("/api/balances")).body).toEqual(before);
  });

  it("optical bought on 2026-10-01 is deadline_passed (claim window ended 30 Nov)", async () => {
    const id = await manualReceipt(app, { date: "2026-10-01", memberId: memberId("Aina"), expenseType: "spectacle_lenses", amountSen: 30000 });
    const result = await confirm(app, id);
    expect(result.channels.company.status).toBe("deadline_passed");
    expect(result.channels.company.deadline).toBe("2026-11-30");
    expect(activeClaims(id, "company")).toHaveLength(0);
  });
});
