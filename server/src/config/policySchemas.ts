import { z } from "zod";
import {
  EXPENSE_TYPES,
  type CompanyPolicy,
  type ExtractedReceipt,
  type InsurancePolicy,
} from "./policyTypes.js";
import { diffDays, isRealDate } from "../lib/dates.js";

// ---------------------------------------------------------------------------
// Shared fragments
// ---------------------------------------------------------------------------

export const expenseTypeSchema = z.enum(EXPENSE_TYPES);
export const relationshipSchema = z.enum(["self", "spouse", "child", "parent", "grandparent"]);
export const documentTypeSchema = z.enum([
  "receipt",
  "tax_invoice",
  "official_receipt",
  "hospital_bill",
  "quotation",
  "payment_slip",
  "not_a_receipt",
]);

export const lineItemFlagsSchema = z.object({
  prescribed: z.boolean().optional(),
  accidentRelated: z.boolean().optional(),
  cosmetic: z.boolean().optional(),
  seriousDisease: z.boolean().optional(),
  cancerTreatment: z.boolean().optional(),
  learningDisability: z.boolean().optional(),
  panelProvider: z.boolean().optional(),
  registeredProvider: z.boolean().optional(),
});

const dateStr = z.string().refine(isRealDate, "not a real calendar date (YYYY-MM-DD)");

export const sourceCitationSchema = z.object({
  documentId: z.string().min(1),
  fileName: z.string().min(1),
  page: z.number().int().positive().optional(),
  quote: z.string().min(1).max(300),
});

export const provenanceSchema = z.object({
  source: z.array(sourceCitationSchema).default([]),
  confidence: z.number().min(0).max(1),
  userEdited: z.boolean().optional(),
});

export const exclusionRuleSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  expenseTypes: z.array(expenseTypeSchema).optional(),
  flags: lineItemFlagsSchema.partial().optional(),
  exceptWhen: lineItemFlagsSchema.partial().optional(),
  source: z.array(sourceCitationSchema).optional(),
  confidence: z.number().min(0).max(1).optional(),
  userEdited: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Company policy
// ---------------------------------------------------------------------------

const benefitCategorySchema = z.enum([
  "outpatient_gp",
  "specialist",
  "dental",
  "optical",
  "health_screening",
  "vaccination",
  "mental_health",
  "maternity",
  "wellness_fitness",
  "flexi_lifestyle",
  "childcare",
  "family_care",
  "professional_development",
  "hospitalisation",
  "other",
]);

const frequencyRuleSchema = z.object({
  expenseTypes: z.array(expenseTypeSchema).min(1),
  maxCount: z.number().int().min(1),
  periodYears: z.number().int().min(1),
  relationships: z.array(relationshipSchema).optional(),
});

const senAmount = z.number().int().min(0);
/** A receipt's rounding adjustment: signed, and under RM1 either way. */
export const roundingSen = z.number().int().min(-99).max(99);

export const companyBenefitSchema = provenanceSchema.extend({
  id: z.string().min(1),
  name: z.string().min(1),
  handbookRef: z.string().optional(),
  category: benefitCategorySchema,
  enabled: z.boolean(),
  coveredRelationships: z.array(relationshipSchema),
  childMaxAge: z.number().int().min(0).max(30).nullable().optional(),
  limitScope: z.enum(["family", "per_person", "employee"]),
  annualLimitSen: senAmount.nullable(),
  perVisitLimitSen: senAmount.nullable().optional(),
  nonPanelPerVisitLimitSen: senAmount.nullable().optional(),
  perMonthLimitSen: senAmount.nullable().optional(),
  perEventLimitSen: senAmount.nullable().optional(),
  maxEventsLifetime: z.number().int().min(0).nullable().optional(),
  maxPersons: z.number().int().min(0).nullable().optional(),
  frequency: z.array(frequencyRuleSchema).optional(),
  coveredExpenseTypes: z.array(expenseTypeSchema),
  excludedExpenseTypes: z.array(expenseTypeSchema),
  conditions: z.array(z.string()),
  requiresPreApproval: z.boolean().optional(),
  effectiveFrom: dateStr.nullable().optional(),
  relationshipEffectiveFrom: z.record(relationshipSchema, dateStr).nullable().optional(),
  notes: z.string().optional(),
});

const companyPolicyObject = z.object({
  schemaVersion: z.literal(1),
  employer: z.object({
    name: z.string().min(1),
    registrationNo: z.string().optional(),
    claimsEmail: z.string().optional(),
    claimsPortal: z.string().optional(),
  }),
  documents: z.array(
    z.object({
      id: z.string().min(1),
      fileName: z.string().min(1),
      title: z.string().min(1),
      issuedOn: dateStr.optional(),
      precedence: z.number().int(),
    })
  ),
  benefitYear: z.object({
    basis: z.enum(["calendar", "employment_anniversary", "custom"]),
    start: dateStr,
    end: dateStr,
    carryForward: z.boolean(),
  }),
  coordination: z.enum(["insurance_first", "company_first"]),
  claimRules: provenanceSchema.extend({
    submissionWindowDays: z.number().int().min(1),
    yearEndCutoff: dateStr.nullable(),
    paymentSchedule: z.string().optional(),
    requiredReceiptFields: z.array(z.string()),
    rejectedDocumentTypes: z.array(documentTypeSchema),
  }),
  eligibility: provenanceSchema.extend({
    rules: z.array(
      z.object({
        employmentType: z.string(),
        eligibleBenefitIds: z.union([z.literal("all"), z.array(z.string())]),
        note: z.string().optional(),
      })
    ),
    proration: z.enum(["none", "full_months_remaining_div_12"]),
  }),
  dependants: provenanceSchema.extend({
    spouseCovered: z.boolean(),
    childMaxAge: z.number().int().min(0).max(30),
    childMaxAgeStudying: z.number().int().min(0).max(30),
    parentsCoveredOnlyBy: z.array(z.string()),
  }),
  generalExclusions: z.array(exclusionRuleSchema),
  benefits: z.array(companyBenefitSchema),
  taxNote: z.string().optional(),
});

export const companyPolicySchema = companyPolicyObject.superRefine((p, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

  checkYear(p.benefitYear.start, p.benefitYear.end, ["benefitYear"], issue);
  if (p.claimRules.yearEndCutoff && p.claimRules.yearEndCutoff < p.benefitYear.end) {
    issue(["claimRules", "yearEndCutoff"], "the year-end cut-off must be on or after the benefit year end");
  }

  const benefitIds = new Set<string>();
  p.benefits.forEach((b, i) => {
    if (benefitIds.has(b.id)) issue(["benefits", i, "id"], `duplicate benefit id '${b.id}'`);
    benefitIds.add(b.id);

    if (b.enabled) {
      if (b.coveredRelationships.length === 0) {
        issue(["benefits", i, "coveredRelationships"], "an enabled benefit must cover at least one person");
      }
      if (b.coveredExpenseTypes.length === 0) {
        issue(["benefits", i, "coveredExpenseTypes"], "an enabled benefit must cover at least one expense type");
      }
    }
    if (b.annualLimitSen != null) {
      for (const key of ["perVisitLimitSen", "nonPanelPerVisitLimitSen", "perMonthLimitSen"] as const) {
        const v = b[key];
        if (v != null && v > b.annualLimitSen) issue(["benefits", i, key], "cannot be more than the annual limit");
      }
    }
    const covered = new Set(b.coveredExpenseTypes);
    const both = b.excludedExpenseTypes.filter((t) => covered.has(t));
    if (both.length > 0) {
      issue(["benefits", i, "excludedExpenseTypes"], `both covered and excluded: ${both.join(", ")}`);
    }
  });

  p.eligibility.rules.forEach((r, i) => {
    if (r.eligibleBenefitIds === "all") return;
    r.eligibleBenefitIds.forEach((id, j) => {
      if (!benefitIds.has(id)) issue(["eligibility", "rules", i, "eligibleBenefitIds", j], `unknown benefit id '${id}'`);
    });
  });
  p.dependants.parentsCoveredOnlyBy.forEach((id, j) => {
    if (!benefitIds.has(id)) issue(["dependants", "parentsCoveredOnlyBy", j], `unknown benefit id '${id}'`);
  });
  checkUniqueIds(p.generalExclusions, ["generalExclusions"], "exclusion", issue);
}) as unknown as z.ZodType<CompanyPolicy>;

// ---------------------------------------------------------------------------
// Insurance policy
// ---------------------------------------------------------------------------

export const insuranceBenefitItemSchema = provenanceSchema.extend({
  id: z.string().min(1),
  name: z.string().min(1),
  scheduleNo: z.string().optional(),
  group: z.enum(["hospitalisation", "outpatient_rider", "accident", "special_outpatient"]),
  enabled: z.boolean(),
  expenseTypes: z.array(expenseTypeSchema).min(1),
  limitType: z.enum(["as_charged", "per_day", "per_visit", "per_year", "per_disability"]),
  limitSen: senAmount.nullable(),
  maxDaysPerYear: z.number().int().min(0).nullable().optional(),
  annualLimitSen: senAmount.nullable().optional(),
  limitGroupId: z.string().nullable().optional(),
  coInsuranceApplies: z.boolean(),
  copay: z
    .object({ panelPercent: z.number().min(0).max(100), nonPanelPercent: z.number().min(0).max(100) })
    .nullable()
    .optional(),
  requires: lineItemFlagsSchema.partial().optional(),
  timeWindow: z
    .object({
      daysBeforeAdmission: z.number().int().min(0).optional(),
      daysAfterDischarge: z.number().int().min(0).optional(),
      hoursAfterAccident: z.number().int().min(0).optional(),
    })
    .nullable()
    .optional(),
});

const insurancePolicyObject = z.object({
  schemaVersion: z.literal(1),
  insurer: z.string().min(1),
  planName: z.string().min(1),
  planCode: z.string().optional(),
  policyNo: z.string().min(1),
  policyOwner: z.string().min(1),
  documents: z.array(
    z.object({
      id: z.string().min(1),
      fileName: z.string().min(1),
      title: z.string().min(1),
      issuedOn: dateStr.optional(),
      precedence: z.number().int(),
    })
  ),
  policyYear: z.object({
    start: dateStr,
    end: dateStr,
    renewsOn: z.string().regex(/^\d{2}-\d{2}$/),
  }),
  insuredPersons: z.array(
    z.object({
      name: z.string().min(1),
      relationship: relationshipSchema,
      dob: dateStr,
      coverStart: dateStr,
      cardNo: z.string().optional(),
    })
  ),
  overallAnnualLimitSen: senAmount.nullable(),
  lifetimeLimitSen: senAmount.nullable(),
  deductibleSen: senAmount,
  coInsurance: z
    .object({ percent: z.number().min(0).max(100), capPerYearSen: senAmount.nullable() })
    .nullable(),
  limitGroups: z.array(
    z.object({ id: z.string().min(1), name: z.string().min(1), annualLimitSen: senAmount })
  ),
  waitingPeriods: z.array(
    z.object({
      kind: z.enum(["accident", "illness", "specified_illness", "pre_existing"]),
      days: z.number().int().min(0),
      conditions: z.array(z.string()).optional(),
    })
  ),
  benefits: z.array(insuranceBenefitItemSchema),
  exclusions: z.array(exclusionRuleSchema),
  claimRules: provenanceSchema.extend({
    submissionWindowDays: z.number().int().min(1),
    windowStartsFrom: z.enum(["treatment_or_discharge"]),
    channels: z.array(z.string()),
    requiredDocuments: z.array(z.string()),
  }),
  ridersNotPurchased: z.array(z.string()),
});

export const insurancePolicySchema = insurancePolicyObject.superRefine((p, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

  checkYear(p.policyYear.start, p.policyYear.end, ["policyYear"], issue);
  // 2028 is a leap year, so 02-29 is accepted as a month-day.
  if (!isRealDate(`2028-${p.policyYear.renewsOn}`)) {
    issue(["policyYear", "renewsOn"], "not a real month-day (MM-DD)");
  }

  const groupIds = new Set<string>();
  p.limitGroups.forEach((g, i) => {
    if (groupIds.has(g.id)) issue(["limitGroups", i, "id"], `duplicate limit group id '${g.id}'`);
    groupIds.add(g.id);
  });

  const itemIds = new Set<string>();
  p.benefits.forEach((b, i) => {
    if (itemIds.has(b.id)) issue(["benefits", i, "id"], `duplicate benefit id '${b.id}'`);
    // Do not let restoring a legacy demo policy reintroduce its broad cancer rule.
    if (b.id === "outpatient_cancer" && b.name === "Outpatient Cancer Treatment" && b.requires?.seriousDisease && !b.requires.cancerTreatment) {
      issue(["benefits", i, "requires"], "Cancer coverage requires cancerTreatment, not the general seriousDisease flag");
    }
    itemIds.add(b.id);
    if (b.limitGroupId && !groupIds.has(b.limitGroupId)) {
      issue(["benefits", i, "limitGroupId"], `no shared limit group '${b.limitGroupId}'`);
    }
    if (b.annualLimitSen != null && b.limitSen != null && b.limitType === "per_visit" && b.limitSen > b.annualLimitSen) {
      issue(["benefits", i, "limitSen"], "cannot be more than the annual limit");
    }
  });

  p.insuredPersons.forEach((person, i) => {
    if (person.name.trim() === "") issue(["insuredPersons", i, "name"], "name is required");
  });
  checkUniqueIds(p.exclusions, ["exclusions"], "exclusion", issue);
}) as unknown as z.ZodType<InsurancePolicy>;

// ---------------------------------------------------------------------------
// Receipt extraction (AI output)
// ---------------------------------------------------------------------------

export const extractedLineItemSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitPriceSen: senAmount,
  amountSen: senAmount,
  expenseType: expenseTypeSchema,
  flags: lineItemFlagsSchema,
  confidence: z.number().min(0).max(1),
});

export const extractedReceiptSchema = z.object({
  documentType: documentTypeSchema,
  merchant: z.object({
    name: z.string(),
    registrationNo: z.string().nullable(),
    address: z.string().nullable(),
  }),
  receiptNo: z.string().nullable(),
  date: dateStr.nullable(),
  dischargeDate: dateStr.nullable().optional(),
  patientName: z.string().nullable(),
  payerName: z.string().nullable(),
  diagnosis: z.string().nullable(),
  currency: z.literal("MYR"),
  lineItems: z.array(extractedLineItemSchema),
  subtotalSen: senAmount.nullable(),
  taxSen: senAmount.nullable(),
  discountSen: senAmount.nullable(),
  roundingSen: roundingSen.nullable().optional(),
  totalSen: senAmount,
  paymentMethod: z.string().nullable(),
  overallConfidence: z.number().min(0).max(1),
  warnings: z.array(z.string()),
}) as unknown as z.ZodType<ExtractedReceipt>;

// ---------------------------------------------------------------------------
// Cross-field helpers and validatePolicy
// ---------------------------------------------------------------------------

type IssueFn = (path: (string | number)[], message: string) => void;

function checkYear(start: string, end: string, base: string[], issue: IssueFn): void {
  if (!isRealDate(start) || !isRealDate(end)) return; // field-level errors already reported
  if (start >= end) {
    issue([...base, "end"], "the end date must be after the start date");
  } else if (diffDays(end, start) > 366) {
    issue([...base, "end"], "a benefit or policy year cannot be longer than 366 days");
  }
}

function checkUniqueIds(items: { id: string }[], base: string[], what: string, issue: IssueFn): void {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.id)) issue([...base, i, "id"], `duplicate ${what} id '${item.id}'`);
    seen.add(item.id);
  });
}

export type PolicyKind = "company" | "insurance";
export interface PolicyValidationError {
  path: string;
  message: string;
}
export type PolicyValidation<K extends PolicyKind> =
  | { ok: true; config: K extends "company" ? CompanyPolicy : InsurancePolicy }
  | { ok: false; errors: PolicyValidationError[] };

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodEffects) return unwrapSchema(schema.innerType());
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return unwrapSchema(schema.unwrap());
  if (schema instanceof z.ZodDefault) return unwrapSchema(schema.removeDefault());
  return schema;
}

/** AI uses null for unstated fields; only optional, non-nullable values may be omitted. */
function omitOptionalNulls(schema: z.ZodTypeAny, value: unknown): unknown {
  if (value === null) return schema.isOptional() && !schema.isNullable() ? undefined : null;
  const inner = unwrapSchema(schema);
  if (inner instanceof z.ZodArray && Array.isArray(value)) {
    return value.map((item) => omitOptionalNulls(inner.element, item));
  }
  if (inner instanceof z.ZodObject && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const result = { ...value } as Record<string, unknown>;
    for (const [key, field] of Object.entries(inner.shape)) {
      if (!(key in result)) continue;
      const normalized = omitOptionalNulls(field as z.ZodTypeAny, result[key]);
      if (normalized === undefined) delete result[key];
      else result[key] = normalized;
    }
    return result;
  }
  return value;
}

/** Recognize optional fields in AI missing paths, including numeric or ID array paths. */
export function isOptionalPolicyField(kind: PolicyKind, path: string): boolean {
  let schema: z.ZodTypeAny = kind === "company" ? companyPolicySchema : insurancePolicySchema;
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    const inner = unwrapSchema(schema);
    if (inner instanceof z.ZodArray) schema = inner.element;
    else if (inner instanceof z.ZodObject && inner.shape[part]) schema = inner.shape[part];
    else return false;
  }
  return schema.isOptional();
}

/** Validate a full config; every error carries a dotted path such as "benefits.3.perVisitLimitSen". */
export function validatePolicy<K extends PolicyKind>(kind: K, config: unknown): PolicyValidation<K> {
  const schema = kind === "company" ? companyPolicySchema : insurancePolicySchema;
  const parsed = schema.safeParse(omitOptionalNulls(schema, config));
  if (parsed.success) {
    return { ok: true, config: parsed.data as K extends "company" ? CompanyPolicy : InsurancePolicy };
  }
  return {
    ok: false,
    errors: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: policyIssueMessage(i) })),
  };
}

/** Keep validator implementation details out of policy review and editor messages. */
function policyIssueMessage(issue: z.ZodIssue): string {
  if (issue.code === "invalid_type") {
    const missing = issue.received === "null" || issue.received === "undefined";
    switch (issue.expected) {
      case "string": return missing ? "Enter this information from your document." : "Enter text for this field.";
      case "number": return "Enter a valid number.";
      case "boolean": return "Choose Yes or No.";
      case "object": return "Add the missing details for this section.";
      case "array": return "Check the items in this list.";
      default: return "Check this value against your document.";
    }
  }
  if (issue.code === "invalid_enum_value" || issue.code === "invalid_literal") return "Choose one of the available options.";
  return issue.message;
}
