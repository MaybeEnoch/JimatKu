/**
 * JimatKu policy configuration types (reference for the implementing agent).
 *
 * Copy into server/src/config/policyTypes.ts and re-export the shared parts to web/src/api/.
 * These types are the contract between: AI document extraction -> manual editing pages -> rules engine.
 *
 * MONEY: every amount is an integer number of sen (RM1.00 = 100). Fields end in `Sen`.
 * DATES: ISO "YYYY-MM-DD" strings, validated as real calendar dates.
 */

// ---------------------------------------------------------------------------
// Shared vocabulary
// ---------------------------------------------------------------------------

export type Relationship = "self" | "spouse" | "child" | "parent" | "grandparent";

/**
 * Line-item expense taxonomy. The AI classifies EVERY receipt line item into exactly one of these.
 * Company benefits, insurance items and LHDN reliefs all map to these types, so the three
 * engines stay deterministic and the AI never decides money.
 */
export const EXPENSE_TYPES = [
  // medical: outpatient
  "gp_consultation",
  "specialist_consultation",
  "prescribed_medication",
  "otc_medication", // bought without a prescription
  "lab_test",
  "medical_procedure_outpatient",
  "medical_consumable", // masks, plasters, sanitiser
  "supplement", // vitamins, fish oil, tonics
  "self_test_device", // e.g. glucose meter, BP monitor, test kits
  // medical: preventive
  "health_screening",
  "vaccination",
  "mental_health_consult",
  // dental
  "dental_routine", // consultation, scaling, polishing, filling, extraction, x-ray, root canal
  "dental_orthodontic", // braces, aligners, retainers
  "dental_cosmetic", // whitening, veneers
  "dental_prosthetic", // crowns, bridges, implants, dentures
  // optical
  "eye_exam",
  "spectacle_frame",
  "spectacle_lenses",
  "contact_lenses",
  "optical_accessory",
  // inpatient
  "hospital_room_board",
  "hospital_icu",
  "hospital_supplies_services", // incl. inpatient medication and lab during admission
  "surgeon_fee",
  "anaesthetist_fee",
  "operating_theatre",
  "inpatient_physician_visit",
  "maternity_delivery",
  "maternity_prenatal_postnatal",
  "fertility_treatment",
  // lifestyle / other reliefs
  "book", // printed books, e-books, journals, magazines, newspapers
  "computer_device", // PC, laptop, tablet, smartphone (personal, not business)
  "device_accessory", // sleeves, chargers, earphones
  "extended_warranty",
  "internet_bill",
  "skills_course", // personal development / online learning / short courses
  "tertiary_education_fee",
  "stationery",
  "sports_membership", // gym/fitness membership and joining fees, training classes
  "sports_facility_fee", // court/facility rental, entry
  "sports_competition_fee",
  "sports_equipment",
  "sports_attire", // clothing and footwear
  "childcare_fee", // registered childcare centre / kindergarten fees incl. meals and activity fees
  "breastfeeding_equipment",
  "disability_equipment",
  "ev_charging",
  "home_green_equipment", // compost machine, food waste grinder, home CCTV
  "tourist_attraction_entry",
  "cultural_event_ticket",
  "parking",
  "other",
] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

/** Qualifiers the AI may attach to a line item. Unknown = not asserted (engine asks for review if it matters). */
export interface LineItemFlags {
  prescribed?: boolean; // medication prescribed at a doctor visit
  accidentRelated?: boolean; // treatment of an accidental injury
  cosmetic?: boolean;
  seriousDisease?: boolean; // diagnosis is on the LHDN serious-disease list
  cancerTreatment?: boolean; // document explicitly identifies treatment for cancer
  learningDisability?: boolean;
  panelProvider?: boolean; // treated at a panel clinic/hospital (cashless)
  registeredProvider?: boolean; // provider registration number visible on the document
}

export interface SourceCitation {
  documentId: string; // id of the uploaded policy document
  fileName: string;
  page?: number;
  quote: string; // short verbatim quote (max ~200 chars) that supports the value
}

/** Every AI-extracted field group carries provenance so the manual editing page can show "why". */
export interface Provenance {
  source: SourceCitation[];
  confidence: number; // 0..1, from the AI; 1 for values the user typed or confirmed
  userEdited?: boolean;
}

export interface ExclusionRule extends Partial<Provenance> {
  id: string;
  text: string; // human-readable rule, shown in result cards as the reason
  expenseTypes?: ExpenseType[]; // excluded line-item types
  flags?: Partial<LineItemFlags>; // excluded when the item carries these flags, e.g. { cosmetic: true }
  exceptWhen?: Partial<LineItemFlags>; // e.g. routine dental excluded except { accidentRelated: true }
}

// ---------------------------------------------------------------------------
// Company handbook configuration
// ---------------------------------------------------------------------------

export type BenefitCategory =
  | "outpatient_gp"
  | "specialist"
  | "dental"
  | "optical"
  | "health_screening"
  | "vaccination"
  | "mental_health"
  | "maternity"
  | "wellness_fitness"
  | "flexi_lifestyle"
  | "childcare"
  | "family_care"
  | "professional_development"
  | "hospitalisation"
  | "other";

export type LimitScope =
  | "family" // one pool shared by employee + all covered dependants
  | "per_person" // separate pool for each covered person
  | "employee"; // only the employee's own expenses, one pool

export interface FrequencyRule {
  expenseTypes: ExpenseType[]; // e.g. ["spectacle_frame","spectacle_lenses","contact_lenses"]
  maxCount: number; // e.g. 1
  periodYears: number; // e.g. 2 (benefit years)
  relationships?: Relationship[]; // apply only to these people (e.g. adults vs children)
}

export interface CompanyBenefit extends Provenance {
  id: string; // stable slug, e.g. "dental"
  name: string; // "Dental"
  handbookRef?: string; // "7.4"
  category: BenefitCategory;
  enabled: boolean;
  coveredRelationships: Relationship[];
  childMaxAge?: number | null; // overrides the general dependant child age for this benefit
  limitScope: LimitScope;
  annualLimitSen: number | null; // null = no annual cap
  perVisitLimitSen?: number | null; // cap per receipt/visit
  nonPanelPerVisitLimitSen?: number | null; // cap per visit at non-panel providers
  perMonthLimitSen?: number | null; // e.g. childcare RM150/month
  perEventLimitSen?: number | null; // e.g. maternity per confinement
  maxEventsLifetime?: number | null;
  maxPersons?: number | null; // e.g. childcare max 2 children
  frequency?: FrequencyRule[];
  coveredExpenseTypes: ExpenseType[];
  excludedExpenseTypes: ExpenseType[];
  conditions: string[]; // e.g. "GP referral letter required" -> shown as a checklist, may trigger needs_review
  requiresPreApproval?: boolean;
  effectiveFrom?: string | null; // whole benefit starts on this date (expenses before it are not covered)
  relationshipEffectiveFrom?: Partial<Record<Relationship, string>> | null; // e.g. { child: "2026-07-01" } when a memo adds children mid-year
  notes?: string;
}

export interface CompanyPolicy {
  schemaVersion: 1;
  employer: {
    name: string;
    registrationNo?: string;
    claimsEmail?: string;
    claimsPortal?: string;
  };
  documents: { id: string; fileName: string; title: string; issuedOn?: string; precedence: number }[];
  benefitYear: {
    basis: "calendar" | "employment_anniversary" | "custom";
    start: string; // "2026-01-01"
    end: string; // "2026-12-31"
    carryForward: boolean;
  };
  coordination: "insurance_first" | "company_first"; // who pays first when both cover the expense
  claimRules: Provenance & {
    submissionWindowDays: number; // 60
    yearEndCutoff: string | null; // "2027-01-15": last day to submit claims for this benefit year
    paymentSchedule?: string;
    requiredReceiptFields: string[];
    rejectedDocumentTypes: DocumentType[]; // e.g. quotation
  };
  eligibility: Provenance & {
    rules: { employmentType: string; eligibleBenefitIds: string[] | "all"; note?: string }[];
    proration: "none" | "full_months_remaining_div_12";
  };
  dependants: Provenance & {
    spouseCovered: boolean;
    childMaxAge: number; // 21
    childMaxAgeStudying: number; // 23
    parentsCoveredOnlyBy: string[]; // benefit ids, e.g. ["family_care"]
  };
  generalExclusions: ExclusionRule[];
  benefits: CompanyBenefit[];
  taxNote?: string;
}

// ---------------------------------------------------------------------------
// Insurance package configuration
// ---------------------------------------------------------------------------

export type InsuranceLimitType = "as_charged" | "per_day" | "per_visit" | "per_year" | "per_disability";

export interface InsuranceBenefitItem extends Provenance {
  id: string; // "room_board"
  name: string;
  scheduleNo?: string;
  group: "hospitalisation" | "outpatient_rider" | "accident" | "special_outpatient";
  enabled: boolean;
  expenseTypes: ExpenseType[];
  limitType: InsuranceLimitType;
  limitSen: number | null; // meaning depends on limitType; null when as_charged
  maxDaysPerYear?: number | null;
  annualLimitSen?: number | null;
  limitGroupId?: string | null; // shared cap, e.g. "opd_rider"
  coInsuranceApplies: boolean;
  copay?: { panelPercent: number; nonPanelPercent: number } | null;
  requires?: Partial<LineItemFlags>; // e.g. accidental dental requires { accidentRelated: true }
  timeWindow?: { daysBeforeAdmission?: number; daysAfterDischarge?: number; hoursAfterAccident?: number } | null;
}

export interface InsurancePolicy {
  schemaVersion: 1;
  insurer: string;
  planName: string;
  planCode?: string;
  policyNo: string;
  policyOwner: string;
  documents: { id: string; fileName: string; title: string; issuedOn?: string; precedence: number }[];
  policyYear: { start: string; end: string; renewsOn: string /* "MM-DD" */ };
  insuredPersons: { name: string; relationship: Relationship; dob: string; coverStart: string; cardNo?: string }[];
  overallAnnualLimitSen: number | null;
  lifetimeLimitSen: number | null;
  deductibleSen: number;
  coInsurance: { percent: number; capPerYearSen: number | null } | null;
  limitGroups: { id: string; name: string; annualLimitSen: number }[];
  waitingPeriods: { kind: "accident" | "illness" | "specified_illness" | "pre_existing"; days: number; conditions?: string[] }[];
  benefits: InsuranceBenefitItem[];
  exclusions: ExclusionRule[];
  claimRules: Provenance & {
    submissionWindowDays: number; // 30
    windowStartsFrom: "treatment_or_discharge";
    channels: string[];
    requiredDocuments: string[];
  };
  ridersNotPurchased: string[];
}

// ---------------------------------------------------------------------------
// Receipts (AI extraction output, validated by the server)
// ---------------------------------------------------------------------------

export type DocumentType = "receipt" | "tax_invoice" | "official_receipt" | "hospital_bill" | "quotation" | "payment_slip" | "not_a_receipt";

export interface ExtractedLineItem {
  description: string;
  quantity: number;
  unitPriceSen: number;
  amountSen: number;
  expenseType: ExpenseType;
  flags: LineItemFlags;
  confidence: number;
}

export interface ExtractedReceipt {
  documentType: DocumentType;
  merchant: { name: string; registrationNo: string | null; address: string | null };
  receiptNo: string | null;
  date: string | null; // treatment/purchase date
  dischargeDate?: string | null; // hospital bills
  patientName: string | null; // as printed
  payerName: string | null;
  diagnosis: string | null;
  currency: "MYR";
  lineItems: ExtractedLineItem[];
  subtotalSen: number | null;
  taxSen: number | null;
  discountSen: number | null;
  /** Signed rounding adjustment as printed: -2 for "Rounding -0.02". */
  roundingSen?: number | null;
  totalSen: number;
  paymentMethod: string | null;
  overallConfidence: number;
  warnings: string[]; // e.g. "total does not equal sum of items", "date unreadable"
}
