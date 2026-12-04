import type { ParsedReceipt } from "../types.js";
import type { ReceiptParser } from "./index.js";

/**
 * Fixtures keyed by demo image filename (e.g. "dental-receipt.png").
 * Any non-matching filename falls back to the generic dental demo receipt.
 */
const fixtures: Record<string, ParsedReceipt> = {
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
  async parse(originalFilename: string): Promise<ParsedReceipt> {
    const key = originalFilename.toLowerCase().replace(/\s+/g, "-");
    const hit = fixtures[key];
    if (hit) return { ...hit };

    // Fallback so uploads never hard-fail in the demo
    console.warn(`MockReceiptParser: no fixture for "${originalFilename}", using dental default`);
    return { ...fixtures["dental-receipt.png"], confidence: 0.4 };
  }
}
