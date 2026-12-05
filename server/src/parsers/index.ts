import type { ParsedReceipt } from "../types.js";
import { isValidIsoDate, isValidCategory, isValidConfidence, mainCategory, rmToSen, validateItems } from "../util.js";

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

/**
 * Strict validation of parser output — the same rules the routes apply.
 * Types are checked (no string/bool coercion), dates must be real calendar
 * dates, amounts must be positive money with at most two decimals, and
 * categories must be known. Anything else is rejected for manual review.
 */
export function validateParsed(raw: unknown): ParsedReceipt {
  const o = (raw ?? {}) as Record<string, unknown>;
  const problems: string[] = [];

  const merchant = typeof o.merchant === "string" ? o.merchant.trim() : "";
  if (!merchant || merchant.length > 200) problems.push("merchant missing or too long");

  let amountSen: number | null = null;
  if (typeof o.amount !== "number") {
    problems.push("amount must be a number");
  } else {
    try {
      amountSen = rmToSen(o.amount);
    } catch {
      problems.push("amount out of range or too small");
    }
  }

  if (!isValidIsoDate(o.date)) problems.push("date is not a valid calendar date");

  if (!isValidConfidence(o.confidence)) problems.push("confidence must be a number in [0,1]");

  // Line items: when the parser returns none, the whole receipt is one line
  // in the receipt-level category (the pre-v2 shape).
  let items: ParsedReceipt["items"] = [];
  let category = typeof o.category === "string" ? o.category.toLowerCase().trim() : "";
  if (Array.isArray(o.items) && o.items.length > 0) {
    const parsed = validateItems(o.items, isValidConfidence(o.confidence) ? o.confidence : 0);
    problems.push(...parsed.problems);
    items = parsed.items;
    if (parsed.problems.length === 0) category = mainCategory(items);
  } else {
    if (!isValidCategory(category)) problems.push(`unknown category "${String(o.category)}"`);
    if (amountSen !== null && isValidConfidence(o.confidence)) {
      items = [{ description: merchant, amount_sen: amountSen, category, confidence: o.confidence }];
    }
  }

  if (problems.length > 0 || amountSen === null) {
    throw new Error(`unverifiable receipt: ${problems.join("; ")}`);
  }

  return {
    merchant,
    amount: amountSen / 100,
    date: o.date as string,
    category,
    confidence: o.confidence as number,
    items,
  };
}
