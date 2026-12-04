import type { ParsedReceipt } from "../types.js";

export interface ReceiptParser {
  parse(originalFilename: string): Promise<ParsedReceipt>;
}
