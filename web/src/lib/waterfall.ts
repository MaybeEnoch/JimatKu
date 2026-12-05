import type { CheckResult } from "../api/types";

export interface WaterfallSegment {
  key: "insurance" | "company" | "you";
  label: string;
  amountSen: number;
}

/**
 * Turn a check result into ordered bar segments: the payers in coordination order, then
 * "You pay". The segments always add up to the receipt total.
 */
export function waterfallSegments(result: Pick<CheckResult, "order" | "totalSen" | "insurancePaysSen" | "companyPaysSen">): WaterfallSegment[] {
  const total = Math.max(0, result.totalSen);
  const payers = result.order.filter((c): c is "insurance" | "company" => c === "insurance" || c === "company");
  const segments: WaterfallSegment[] = [];
  let left = total;
  for (const p of payers) {
    const raw = p === "insurance" ? result.insurancePaysSen : result.companyPaysSen;
    const amount = Math.min(left, Math.max(0, raw));
    segments.push({ key: p, label: p === "insurance" ? "Insurance pays" : "Company pays", amountSen: amount });
    left -= amount;
  }
  segments.push({ key: "you", label: "You pay", amountSen: left });
  return segments;
}
