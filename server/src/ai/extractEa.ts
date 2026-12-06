/**
 * EA form decoding (v3 special feature 1). ILMU vision reads the form into a fixed
 * JSON schema. The AI only READS text: code decides every tax number, and the
 * privacy rule is enforced here — the IC number and full name are dropped before
 * anything is stored or returned.
 */
import { z } from "zod";
import { isRealDate } from "../lib/dates.js";
import { rmToSen } from "../lib/money.js";

export const EA_FIELD_KEYS = [
  "employerName",
  "grossSalarySen",
  "bonusSen",
  "allowancesSen",
  "otherIncomeSen",
  "epfEmployeeSen",
  "socsoSen",
  "eisSen",
  "pcbPaidSen",
  "zakatPaidSen",
] as const;
export type EaFieldKey = (typeof EA_FIELD_KEYS)[number];

const senAmount = z.number().int().min(0).max(2_000_000_000);

/** Fixed JSON schema the AI must fill (proposal 6.1). */
export const eaExtractionSchema = z.object({
  employerName: z.string().min(1).max(200),
  grossSalarySen: senAmount,
  bonusSen: senAmount.default(0),
  allowancesSen: senAmount.default(0),
  otherIncomeSen: senAmount.default(0),
  epfEmployeeSen: senAmount.default(0),
  socsoSen: senAmount.default(0),
  eisSen: senAmount.default(0),
  pcbPaidSen: senAmount.default(0),
  zakatPaidSen: senAmount.default(0),
  /** 0-1 per field, surfaced on the confirm screen. */
  confidence: z.record(z.string(), z.number().min(0).max(1)).default({}),
  warnings: z.array(z.string()).default([]),
});
export type EaExtraction = z.infer<typeof eaExtractionSchema>;

/** Money in the AI reply may arrive as sen, RM numbers or RM strings; normalise to sen. */
function toSen(v: unknown): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Math.round(v));
  try {
    return rmToSen(String(v));
  } catch {
    return 0;
  }
}

const MONEY_FIELDS: EaFieldKey[] = [
  "grossSalarySen",
  "bonusSen",
  "allowancesSen",
  "otherIncomeSen",
  "epfEmployeeSen",
  "socsoSen",
  "eisSen",
  "pcbPaidSen",
  "zakatPaidSen",
];

/**
 * Clean the raw AI reply into an EaExtraction. Throws (so chatJson retries once)
 * when the reply is not EA-shaped at all.
 */
export function parseEaExtraction(raw: unknown): EaExtraction {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("not an EA extraction");
  const r = raw as Record<string, unknown>;
  // The schema fields may come named in sen (preferred) or in RM — accept both, sen wins.
  const out: Record<string, unknown> = { confidence: {}, warnings: [] };
  if (typeof r.employerName === "string" && r.employerName.trim()) out.employerName = r.employerName.trim();
  else throw new Error("no employer name on the EA form");
  for (const field of MONEY_FIELDS) {
    out[field] = toSen(r[field] ?? toSen(r[field.replace(/Sen$/, "")]));
  }
  if (out.grossSalarySen === 0 && (r.grossSalary ?? r.gross_salary) == null) {
    // No gross salary anywhere: not a usable EA read.
    if (toSen(r.grossSalary) === 0) throw new Error("no gross salary on the EA form");
  }
  const confidence: Record<string, number> = {};
  if (typeof r.confidence === "object" && r.confidence !== null && !Array.isArray(r.confidence)) {
    for (const [k, v] of Object.entries(r.confidence as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n)) confidence[k] = Math.min(1, Math.max(0, n));
    }
  }
  out.confidence = confidence;
  if (Array.isArray(r.warnings)) out.warnings = r.warnings.filter((w) => typeof w === "string");

  return eaExtractionSchema.parse(out);
}

// ---------------------------------------------------------------------------
// Fictional sample EA (offline demo, proposal 10: gross 54,000, EPF 5,940, PCB 1,200)
// ---------------------------------------------------------------------------

export const SAMPLE_EA: EaExtraction = {
  employerName: "Acme Sdn Bhd",
  grossSalarySen: 5_400_000,
  bonusSen: 0,
  allowancesSen: 0,
  otherIncomeSen: 0,
  epfEmployeeSen: 594_000,
  socsoSen: 0,
  eisSen: 0,
  pcbPaidSen: 120_000,
  zakatPaidSen: 0,
  confidence: Object.fromEntries(EA_FIELD_KEYS.map((k) => [k, 0.99])),
  warnings: [],
};

/** The EA field labels shown to the user; order matches the confirm screen. */
export const EA_FIELD_LABELS: Record<EaFieldKey, string> = {
  employerName: "Employer name",
  grossSalarySen: "Gross salary for the year",
  bonusSen: "Bonus",
  allowancesSen: "Allowances",
  otherIncomeSen: "Other income",
  epfEmployeeSen: "EPF (employee share)",
  socsoSen: "SOCSO",
  eisSen: "EIS",
  pcbPaidSen: "PCB (tax already paid)",
  zakatPaidSen: "Zakat paid",
};

/** Fields with per-field tap-to-explain keys (i18n: ea.fields.<key>). */
export const EA_EXPLAIN_KEYS: Record<EaFieldKey, string | null> = {
  employerName: "employerName",
  grossSalarySen: "grossSalary",
  bonusSen: "bonus",
  allowancesSen: "allowances",
  otherIncomeSen: "otherIncome",
  epfEmployeeSen: "epf",
  socsoSen: "socso",
  eisSen: "eis",
  pcbPaidSen: "pcb",
  zakatPaidSen: "zakat",
};

/** A date is only used for the record's YA tag; unused for the numbers themselves. */
export const isEaDate = isRealDate;
