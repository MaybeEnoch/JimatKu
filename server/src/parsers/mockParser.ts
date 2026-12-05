import type { ParsedReceipt } from "../types.js";
import { validateParsed, type ParserInput, type ReceiptParser } from "./index.js";

/**
 * Fixtures keyed by demo image filename (e.g. "dental-receipt.png").
 * Unknown filenames throw so untrusted input never becomes fabricated
 * financial data — the caller surfaces the error for manual review.
 */
// Raw parser output, as the AI would return it: validateParsed builds the line items.
const fixtures: Record<string, Record<string, unknown>> = {
  "dental-receipt.png": {
    merchant: "Taming Sari Dental Clinic",
    amount: 180,
    date: "2026-12-04",
    category: "dental",
    confidence: 0.97,
  },
  "optical-receipt.png": {
    merchant: "Vision Point Optometry",
    amount: 420,
    date: "2026-12-04",
    category: "optical",
    confidence: 0.95,
  },
  "medical-receipt.png": {
    merchant: "Klinik Sejahtera",
    amount: 250,
    date: "2026-12-04",
    category: "medical",
    confidence: 0.96,
  },
};

export class MockReceiptParser implements ReceiptParser {
  async parse(input: ParserInput): Promise<ParsedReceipt> {
    const key = input.originalFilename.toLowerCase().replace(/\s+/g, "-");
    const hit = fixtures[key];
    if (!hit) {
      throw new Error(
        `no fixture for "${input.originalFilename}" — mock parser only recognizes demo images; configure RECEIPT_AI_* for real parsing`
      );
    }
    return validateParsed(hit);
  }
}
