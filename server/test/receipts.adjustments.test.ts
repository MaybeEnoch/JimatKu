import { describe, expect, it, afterAll, beforeEach } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { confirm, memberId } from "./receiptApi.js";
import { exampleReceipts } from "../src/ai/extractReceipt.js";
import { parseReceiptExtraction } from "../src/ai/normalizeReceipt.js";

/**
 * A receipt's total is its items, minus discount, plus tax, plus a signed rounding
 * adjustment. When those printed amounts explain the gap, the receipt can be checked, and
 * claims and relief use what was actually paid.
 */
const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

async function entry(fields: object) {
  const res = await testRequest(app)
    .post("/api/receipts/manual")
    .send({ documentType: "receipt", merchantName: "Klinik Demo", date: "2026-11-20", patientMemberId: memberId("Aina"), ...fields });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: number; status: string; reviewIssues: { path: string }[] };
}

const item = (expenseType: string, amountSen: number) => ({ description: expenseType, quantity: 1, unitPriceSen: amountSen, amountSen, expenseType, flags: {} });
const sums = (r: { insurancePaysSen: number; companyPaysSen: number; outOfPocketSen: number; totalSen: number }) =>
  expect(r.insurancePaysSen + r.companyPaysSen + r.outOfPocketSen).toBe(r.totalSen);

describe("discount, tax and rounding", () => {
  it("a rounding-down adjustment is accepted and the payers stay within the total", async () => {
    // RM480.02 of dental, rounded down to RM480.00.
    const r = await entry({ totalSen: 48000, roundingSen: -2, lineItems: [item("dental_routine", 48002)] });
    expect(r.status, JSON.stringify(r.reviewIssues)).toBe("ready");
    const result = await confirm(app, r.id);
    expect(result.companyPaysSen).toBe(30000);
    expect(result.outOfPocketSen).toBe(18000);
    sums(result);
  });

  it("a bill discount lowers what can be claimed", async () => {
    // RM500 dental, RM300 off: RM200 paid. The company's RM300 dental limit is not reached.
    const r = await entry({ totalSen: 20000, discountSen: 30000, lineItems: [item("dental_routine", 50000)] });
    expect(r.status, JSON.stringify(r.reviewIssues)).toBe("ready");
    const result = await confirm(app, r.id);
    expect(result.companyPaysSen).toBe(20000);
    expect(result.outOfPocketSen).toBe(0);
    sums(result);
  });

  it("tax added on top counts as paid, so it can be claimed too", async () => {
    // RM500 tablet + RM40 SST = RM540. The demo company's flexi benefit pays the whole RM540;
    // without the tax spread over the item it would stop at the RM500 item price.
    const r = await entry({ totalSen: 54000, taxSen: 4000, lineItems: [item("computer_device", 50000)] });
    expect(r.status, JSON.stringify(r.reviewIssues)).toBe("ready");
    const result = await confirm(app, r.id);
    expect(result.lineItems[0].amountSen).toBe(54000);
    expect(result.companyPaysSen + result.reliefSen).toBe(54000);
    sums(result);
  });

  it("tax already inside the prices needs nothing extra", async () => {
    const r = await entry({ totalSen: 10600, taxSen: 600, lineItems: [item("computer_device", 10600)] });
    expect(r.status, JSON.stringify(r.reviewIssues)).toBe("ready");
  });

  it("a gap the printed amounts do not explain still needs review", async () => {
    const r = await entry({ totalSen: 45000, discountSen: 1000, lineItems: [item("dental_routine", 50000)] });
    expect(r.status).toBe("needs_review");
    expect(r.reviewIssues.some((i) => i.path === "totalSen")).toBe(true);
  });

  it("rejects a rounding adjustment of RM1 or more", async () => {
    const res = await testRequest(app).post("/api/receipts/manual").send({ roundingSen: -100 });
    expect(res.status).toBe(400);
  });
});

describe("reading discounts and rounding from the AI", () => {
  const base = () => structuredClone(exampleReceipts()[0].extraction);

  it("moves negative lines out of the items: rounding to roundingSen, the rest to discountSen", () => {
    const receipt = base();
    const first = receipt.lineItems[0];
    const parsed = parseReceiptExtraction({
      ...receipt,
      discountSen: null,
      lineItems: [
        first,
        { ...first, description: "Member discount", unitPriceSen: null, amountSen: "-5.00" },
        { ...first, description: "Rounding Adj", unitPriceSen: null, amountSen: -2 },
      ],
    });
    expect(parsed.lineItems).toHaveLength(1);
    expect(parsed.discountSen).toBe(500);
    expect(parsed.roundingSen).toBe(-2);
  });

  it.each([
    ["-0.02", -2],
    ["RM -0.02", -2],
    ["(0.02)", -2],
    [-0.02, -2],
    [-2, -2],
    ["0.02-", -2],
    ["0.01", 1],
  ])("reads the rounding adjustment %s as %i sen", (printed, sen) => {
    expect(parseReceiptExtraction({ ...base(), roundingSen: printed }).roundingSen).toBe(sen);
  });

  it("counts an amount once when the model reports it both as a field and as a negative line", () => {
    const receipt = base();
    const first = receipt.lineItems[0];
    const parsed = parseReceiptExtraction({
      ...receipt,
      discountSen: 500,
      roundingSen: -2,
      lineItems: [
        first,
        { ...first, description: "Discount", unitPriceSen: null, amountSen: "5.00-" },
        { ...first, description: "Rounding", unitPriceSen: null, amountSen: -2 },
      ],
    });
    expect(parsed.lineItems).toHaveLength(1);
    expect(parsed.discountSen).toBe(500);
    expect(parsed.roundingSen).toBe(-2);
  });

  it("reads a discount printed as negative as a positive discount", () => {
    expect(parseReceiptExtraction({ ...base(), discountSen: "-5.00" }).discountSen).toBe(500);
  });
});
