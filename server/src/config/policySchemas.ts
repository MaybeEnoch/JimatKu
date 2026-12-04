import { z } from "zod";
import {
  EXPENSE_TYPES,
  type CompanyPolicy,
  type InsurancePolicy,
} from "./policyTypes.js";
import { isRealDate } from "../lib/dates.js";

// ---------------------------------------------------------------------------
// Shared fragments
// ---------------------------------------------------------------------------

export const relationshipSchema = z.enum(["self", "spouse", "child", "parent", "grandparent"]);

export const lineItemFlagsSchema = z.object({
  prescribed: z.boolean().optional(),
  accidentRelated: z.boolean().optional(),
  cosmetic: z.boolean().optional(),
  seriousDisease: z.boolean().optional(),
  learningDisability: z.boolean().optional(),
  panelProvider: z.boolean().optional(),
  registeredProvider: z.boolean().optional(),
});

const dateStr = z.string().refine(isRealDate, "not a real calendar date (YYYY-MM-DD)");

export const sourceCitationSchema = z.object({
  documentId: z.string().min(1),
  fileName: z.string().min(1),
  page: z.number().int().positive().optional(),
  quote: z.string().min(1).max(400),
});

export const provenanceSchema = z.object({
  source: z.array(sourceCitationSchema).default([]),
  confidence: z.number().min(0).max(1),
  userEdited: z.boolean().optional(),
});

export const exclusionRuleSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  expenseTypes: z.array(z.enum(EXPENSE_TYPES)).optional(),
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
  expenseTypes: z.array(z.enum(EXPENSE_TYPES)).min(1),
  maxCount: z.number().int().min(1),
  periodYears: z.number().int().min(1),
  relationships: z.array(relationshipSchema).optional(),
});

const senAmount = z.number().int().min(0);

export const companyBenefitSchema = provenanceSchema.extend({
  id: z.string().min(1),
  name: z.string().min(1),
  handbookRef: z.string().optional(),
  category: benefitCategorySchema,
  enabled: z.boolean(),
  coveredRelationships: z.array(relationshipSchema),
  childMaxAge: z.number().int().min(0).nullable().optional(),
  limitScope: z.enum(["family", "per_person", "employee"]),
  annualLimitSen: senAmount.nullable(),
  perVisitLimitSen: senAmount.nullable().optional(),
  nonPanelPerVisitLimitSen: senAmount.nullable().optional(),
  perMonthLimitSen: senAmount.nullable().optional(),
  perEventLimitSen: senAmount.nullable().optional(),
  maxEventsLifetime: z.number().int().min(0).nullable().optional(),
  maxPersons: z.number().int().min(0).nullable().optional(),
  frequency: z.array(frequencyRuleSchema).optional(),
  coveredExpenseTypes: z.array(z.enum(EXPENSE_TYPES)),
  excludedExpenseTypes: z.array(z.enum(EXPENSE_TYPES)),
  conditions: z.array(z.string()),
  requiresPreApproval: z.boolean().optional(),
  effectiveFrom: dateStr.nullable().optional(),
  relationshipEffectiveFrom: z.record(relationshipSchema, dateStr).nullable().optional(),
  notes: z.string().optional(),
});

export const companyPolicySchema = z.object({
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
    rejectedDocumentTypes: z.array(z.string()),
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
    childMaxAge: z.number().int().min(0),
    childMaxAgeStudying: z.number().int().min(0),
    parentsCoveredOnlyBy: z.array(z.string()),
  }),
  generalExclusions: z.array(exclusionRuleSchema),
  benefits: z.array(companyBenefitSchema),
  taxNote: z.string().optional(),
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
  expenseTypes: z.array(z.enum(EXPENSE_TYPES)).min(1),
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

export const insurancePolicySchema = z.object({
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
}) as unknown as z.ZodType<InsurancePolicy>;
