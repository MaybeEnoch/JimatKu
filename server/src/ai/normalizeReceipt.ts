/**
 * Clean up a receipt extraction (from ILMU AI or the offline example data) into a valid
 * ExtractedReceipt: money strings to sen, impossible dates to null with a warning, and the
 * line amount recomputed only when it is missing.
 */
import { extractedReceiptSchema } from "../config/policySchemas.js";
import { EXPENSE_TYPES, type ExtractedReceipt } from "../config/policyTypes.js";
import { isRealDate } from "../lib/dates.js";
import { rmToSen } from "../lib/money.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const KNOWN = new Set<string>(EXPENSE_TYPES);

function toSen(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0) return v;
  try {
    return rmToSen(typeof v === "number" ? String(v) : String(v));
  } catch {
    return null;
  }
}

/** Throws (so chatJson asks the model once more) when the reply is not a receipt-shaped object. */
export function parseReceiptExtraction(raw: unknown): ExtractedReceipt {
  if (!isObj(raw) || !Array.isArray(raw.lineItems)) throw new Error("not a receipt extraction");
  const r = structuredClone(raw);
  const warnings: string[] = Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === "string") : [];

  for (const key of ["date", "dischargeDate"]) {
    const v = r[key];
    if (v != null && (typeof v !== "string" || !isRealDate(v))) {
      warnings.push(`The ${key === "date" ? "date" : "discharge date"} '${String(v)}' could not be read`);
      r[key] = null;
    }
  }
  for (const key of ["subtotalSen", "taxSen", "discountSen"]) r[key] = toSen(r[key]);
  r.totalSen = toSen(r.totalSen);
  if (r.totalSen == null) throw new Error("no total on the receipt");

  r.lineItems = (r.lineItems as unknown[]).filter(isObj).map((li) => {
    const quantity = Number.isInteger(li.quantity) && (li.quantity as number) > 0 ? (li.quantity as number) : 1;
    const unit = toSen(li.unitPriceSen);
    let amount = toSen(li.amountSen);
    if (amount == null && unit != null) amount = unit * quantity;
    if (amount == null) throw new Error("no readable amount on a receipt item");
    const type = typeof li.expenseType === "string" && KNOWN.has(li.expenseType) ? li.expenseType : "other";
    if (type !== li.expenseType) warnings.push(`Unknown category '${String(li.expenseType)}' on '${String(li.description)}' set to other`);
    const conf = typeof li.confidence === "number" ? li.confidence : Number(li.confidence);
    return {
      description: typeof li.description === "string" && li.description.trim() ? li.description.trim() : "Item",
      quantity,
      unitPriceSen: unit ?? amount,
      amountSen: amount,
      expenseType: type,
      flags: isObj(li.flags) ? Object.fromEntries(Object.entries(li.flags).filter(([, v]) => typeof v === "boolean")) : {},
      confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0.5,
    };
  });

  const merchant = isObj(r.merchant) ? r.merchant : {};
  r.merchant = {
    name: typeof merchant.name === "string" ? merchant.name : "",
    registrationNo: typeof merchant.registrationNo === "string" ? merchant.registrationNo : null,
    address: typeof merchant.address === "string" ? merchant.address : null,
  };
  for (const key of ["receiptNo", "patientName", "payerName", "diagnosis", "paymentMethod"]) {
    if (typeof r[key] !== "string" || !(r[key] as string).trim()) r[key] = null;
  }
  r.dischargeDate ??= null;
  r.currency = "MYR";
  if (typeof raw.currency === "string" && raw.currency.toUpperCase() !== "MYR") {
    warnings.push(`Currency is ${raw.currency}, not MYR`);
  }
  const oc = Number(r.overallConfidence);
  r.overallConfidence = Number.isFinite(oc) ? Math.min(1, Math.max(0, oc)) : 0.5;
  r.warnings = [...new Set(warnings)];
  return extractedReceiptSchema.parse(r);
}
