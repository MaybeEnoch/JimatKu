import { CATEGORIES as CATEGORY_LIST, type ParsedReceipt } from "../types.js";

export interface ParserInput {
  /** Raw image bytes as stored on disk. */
  imageBytes: Buffer;
  /** Original upload filename (used by the mock parser's fixture lookup). */
  originalFilename: string;
  /** Mimetype reported by the multipart upload. */
  mimetype: string;
}

export interface ReceiptParser {
  parse(input: ParserInput): Promise<ParsedReceipt>;
}

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CATEGORIES: readonly string[] = CATEGORY_LIST;

/**
 * Strict validation of parser output: unknown/low-confidence results are kept
 * as review candidates (category "medical" fallback is removed) rather than
 * silently rewritten into financial data.
 */
export function validateParsed(raw: unknown): ParsedReceipt {
  const o = (raw ?? {}) as Record<string, unknown>;
  const merchant = typeof o.merchant === "string" ? o.merchant.trim() : "";
  const amount = Number(o.amount);
  const date = typeof o.date === "string" ? o.date : "";
  const category = typeof o.category === "string" ? o.category.toLowerCase().trim() : "";
  const confidence = Number(o.confidence);

  const problems: string[] = [];
  if (!merchant) problems.push("merchant missing");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) problems.push("amount out of range");
  if (!ISO_DATE.test(date)) problems.push("date not a valid ISO date");
  const validCategory = CATEGORIES.includes(category);
  if (!validCategory) problems.push(`unknown category "${category}"`);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) problems.push("confidence out of range");

  if (problems.length > 0) {
    throw new Error(`unverifiable receipt: ${problems.join("; ")}`);
  }

  return {
    merchant,
    amount: Math.round(amount * 100) / 100,
    date,
    category,
    confidence,
  };
}
