import { expect, it } from "vitest";
import { exampleReceipts } from "../src/ai/extractReceipt.js";
import { parseReceiptExtraction } from "../src/ai/normalizeReceipt.js";

it.each([null, undefined, "unreadable"])("rejects an unknown line amount (%s) so AI can retry instead of inventing zero", (amount) => {
  const receipt = structuredClone(exampleReceipts()[0].extraction);
  const item = { ...receipt.lineItems[0], unitPriceSen: null, amountSen: amount, confidence: 1 };
  expect(() => parseReceiptExtraction({ ...receipt, lineItems: [item] })).toThrow("no readable amount");
});

it("derives an omitted line total from the printed unit price and quantity", () => {
  const receipt = structuredClone(exampleReceipts()[0].extraction);
  const item = { ...receipt.lineItems[0], unitPriceSen: 2500, quantity: 2, amountSen: null };
  expect(parseReceiptExtraction({ ...receipt, lineItems: [item] }).lineItems[0].amountSen).toBe(5000);
});

it("preserves an explicitly printed zero amount", () => {
  const receipt = structuredClone(exampleReceipts()[0].extraction);
  const item = { ...receipt.lineItems[0], unitPriceSen: null, amountSen: 0 };
  expect(parseReceiptExtraction({ ...receipt, lineItems: [item] }).lineItems[0]).toMatchObject({ unitPriceSen: 0, amountSen: 0 });
});
