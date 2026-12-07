/**
 * Clean up a receipt extraction (from ILMU AI or the offline example data) into a valid
 * ExtractedReceipt: money strings to sen, impossible dates to null with a warning, the line
 * amount recomputed only when it is missing, and discount or rounding lines (negative
 * amounts) moved out of the items into discountSen / roundingSen. Common model mistakes are
 * also undone: detail lines listed as items, the total copied into the discount, and noisy
 * warnings.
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

/** Like toSen, but keeps a sign: -2, "-0.02", "RM -0.02", "0.02-" and "(0.02)" are all -2 sen. */
function toSignedSen(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v)) return v; // already sen
  if (typeof v === "number") {
    const sen = toSen(String(Math.abs(v))); // RM as a decimal number
    return sen == null ? null : v < 0 ? -sen : sen;
  }
  if (typeof v !== "string") return toSen(v);
  const s = v.trim().replace(/^RM\s*/i, "");
  const neg = /^-|-$|^\(.*\)$/.test(s);
  const sen = toSen(s.replace(/^-\s*(RM\s*)?/i, "").replace(/\s*-$/, "").replace(/^\((.*)\)$/, "$1"));
  return sen == null ? null : neg ? -sen : sen;
}

const ROUNDING = /round/i;
/** "26.270ltr@RM3.420/ltr": the quantity and unit price of the item above, not an item. */
const DETAIL_LINE = /^\s*[\d.,]+\s*(ltr|lt|l|litres?|liters?|kg|pcs?|x)\b\s*(@|x)/i;
/** Model warnings that are wrong, or that repeat what the app checks itself. */
const NOISE =
  /add up to|date format|past or future|today is|currency is (rm|myr)\b|fuel station invoice|standard retail receipt|subsidy information|treated as (a )?discount|per (the )?(rules|instructions)|no (patient|payer)( ?(\/|or|and) ?(patient|payer))? name/i;

/** Throws (so chatJson asks the model once more) when the reply is not a receipt-shaped object. */
export function parseReceiptExtraction(raw: unknown): ExtractedReceipt {
  if (!isObj(raw) || !Array.isArray(raw.lineItems)) throw new Error("not a receipt extraction");
  const r = structuredClone(raw);
  const warnings: string[] = Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === "string" && !NOISE.test(w)) : [];

  for (const key of ["date", "dischargeDate"]) {
    const v = r[key];
    if (v != null && (typeof v !== "string" || !isRealDate(v))) {
      warnings.push(`The ${key === "date" ? "date" : "discharge date"} '${String(v)}' could not be read`);
      r[key] = null;
    }
  }
  for (const key of ["subtotalSen", "taxSen"]) r[key] = toSen(r[key]);
  const discount = toSignedSen(r.discountSen);
  const discountField = discount == null ? null : Math.abs(discount); // printed as "-5.00" or "5.00"
  const roundingField = toSignedSen(r.roundingSen);
  let discountLines: number | null = null;
  let roundingLines: number | null = null;
  r.totalSen = toSen(r.totalSen);
  if (r.totalSen == null) throw new Error("no total on the receipt");

  // Detail lines go first, so a negative one cannot count the same discount twice. They are
  // kept when no other priced item exists, rather than leaving the receipt with none.
  const listed = (r.lineItems as unknown[]).filter(isObj);
  const named = listed.filter((li) => !DETAIL_LINE.test(String(li.description ?? "")));
  const hasItem = named.some((li) => (toSignedSen(li.amountSen) ?? toSignedSen(li.unitPriceSen) ?? -1) >= 0);

  // A negative line is a discount or a rounding adjustment the model listed as an item.
  const items = (hasItem ? named : listed).filter((li) => {
    const amount = toSignedSen(li.amountSen) ?? toSignedSen(li.unitPriceSen);
    if (amount == null || amount >= 0) return true;
    if (ROUNDING.test(String(li.description ?? ""))) roundingLines = (roundingLines ?? 0) + amount;
    else discountLines = (discountLines ?? 0) - amount;
    return false;
  });
  // The model may report the same amount both ways; the field it filled in wins, unless it is
  // as large as the total, which means the model copied the total into it.
  const copiedTotal = discountField != null && discountField > 0 && discountField >= (r.totalSen as number);
  const discountSen = copiedTotal ? discountLines : (discountField ?? discountLines);
  let roundingSen = roundingField ?? roundingLines;
  if (roundingSen != null && Math.abs(roundingSen) > 99) {
    warnings.push(`The rounding adjustment ${roundingSen / 100} looks wrong`);
    roundingSen = null;
  }
  r.discountSen = discountSen;
  r.roundingSen = roundingSen;

  r.lineItems = items.map((li) => {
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
  if (typeof raw.currency === "string" && !/^\s*(RM\.?|MYR)?\s*$/i.test(raw.currency)) {
    warnings.push(`Currency is ${raw.currency}, not MYR`);
  }
  const oc = Number(r.overallConfidence);
  r.overallConfidence = Number.isFinite(oc) ? Math.min(1, Math.max(0, oc)) : 0.5;
  r.warnings = [...new Set(warnings)];
  return extractedReceiptSchema.parse(r);
}
