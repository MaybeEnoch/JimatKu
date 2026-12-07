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

it("cleans up a misread petrol receipt with a fuel subsidy", () => {
  const receipt = structuredClone(exampleReceipts()[0].extraction);
  const line = (description: string, amountSen: number) => ({ ...receipt.lineItems[0], description, quantity: 1, unitPriceSen: amountSen, amountSen });
  const out = parseReceiptExtraction({
    ...receipt,
    currency: "RM",
    lineItems: [line("FuelSave 95 (Pump 13)", 8984), line("26.270ltr@RM3.420/ltr", 8984), line("BUDI95 Subsidy", -3757)],
    discountSen: 5227,
    totalSen: 5227,
    warnings: [
      "Items add up to RM 7514 but total is RM 5227",
      "The date format was converted",
      "Currency is RM, not MYR",
      "This may be a fuel station invoice",
      "No patient or payer name found",
      "Subsidy information block is present but not part of the receipt content per rules.",
      "Receipt shows 'BUDI95 Subsidy' as a separate line, which is treated as a discount.",
      "Blurry bottom",
    ],
  });
  expect(out.lineItems.map((li) => li.amountSen)).toEqual([8984]);
  expect(out.discountSen).toBe(3757);
  expect(out.warnings).toEqual(["Blurry bottom"]);
});

it("keeps the warning for a foreign currency", () => {
  const receipt = structuredClone(exampleReceipts()[0].extraction);
  expect(parseReceiptExtraction({ ...receipt, currency: "SGD" }).warnings).toContain("Currency is SGD, not MYR");
});
