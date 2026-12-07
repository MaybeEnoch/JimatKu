/**
 * Editable parameters for the Company Handbook and Insurance pages.
 * The frontend renders the manual editor from this data instead of hardcoding fields.
 *
 * `path` is a dotted path into the config. `[]` marks a repeatable item, e.g.
 * `benefits[].annualLimitSen` is the annual limit on every benefit card.
 */
import { EXPENSE_TYPES, type ExpenseType, type Relationship } from "./policyTypes.js";

export type CatalogControl =
  | "text"
  | "money"
  | "percent"
  | "integer"
  | "date"
  | "month-day"
  | "boolean"
  | "select"
  | "multiselect"
  | "relationships"
  | "expenseTypes"
  | "list-text";

export interface CatalogEntry {
  path: string;
  label: string;
  help: string;
  control: CatalogControl;
  options?: { value: string; label: string }[];
  unit?: string;
  group: string;
  readOnly?: boolean;
}

export interface CatalogGroup {
  id: string;
  label: string;
  /** Path of the repeatable list this group edits, e.g. "benefits". */
  repeatable?: string;
}

const opts = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

export const RELATIONSHIPS: { value: Relationship; label: string }[] = [
  { value: "self", label: "Employee (self)" },
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "parent", label: "Parent" },
  { value: "grandparent", label: "Grandparent" },
];

export const EXPENSE_TYPE_INFO: Record<ExpenseType, { label: string; group: string }> = {
  gp_consultation: { label: "GP consultation", group: "Outpatient" },
  specialist_consultation: { label: "Specialist consultation", group: "Outpatient" },
  prescribed_medication: { label: "Prescribed medication", group: "Outpatient" },
  otc_medication: { label: "Over-the-counter medication", group: "Outpatient" },
  lab_test: { label: "Lab test", group: "Outpatient" },
  medical_procedure_outpatient: { label: "Outpatient procedure", group: "Outpatient" },
  medical_consumable: { label: "Medical consumables", group: "Outpatient" },
  supplement: { label: "Supplements and vitamins", group: "Outpatient" },
  self_test_device: { label: "Self-test device or kit", group: "Outpatient" },
  health_screening: { label: "Health screening", group: "Preventive" },
  vaccination: { label: "Vaccination", group: "Preventive" },
  mental_health_consult: { label: "Mental health consultation", group: "Preventive" },
  dental_routine: { label: "Routine dental (scaling, filling, extraction)", group: "Dental" },
  dental_orthodontic: { label: "Orthodontics (braces, aligners)", group: "Dental" },
  dental_cosmetic: { label: "Cosmetic dental (whitening, veneers)", group: "Dental" },
  dental_prosthetic: { label: "Crowns, bridges, implants, dentures", group: "Dental" },
  eye_exam: { label: "Eye examination", group: "Optical" },
  spectacle_frame: { label: "Spectacle frame", group: "Optical" },
  spectacle_lenses: { label: "Spectacle lenses", group: "Optical" },
  contact_lenses: { label: "Contact lenses", group: "Optical" },
  optical_accessory: { label: "Optical accessory", group: "Optical" },
  hospital_room_board: { label: "Hospital room and board", group: "Hospital" },
  hospital_icu: { label: "Intensive care", group: "Hospital" },
  hospital_supplies_services: { label: "Hospital supplies and services", group: "Hospital" },
  surgeon_fee: { label: "Surgeon fee", group: "Hospital" },
  anaesthetist_fee: { label: "Anaesthetist fee", group: "Hospital" },
  operating_theatre: { label: "Operating theatre", group: "Hospital" },
  inpatient_physician_visit: { label: "Inpatient doctor visit", group: "Hospital" },
  maternity_delivery: { label: "Delivery", group: "Maternity" },
  maternity_prenatal_postnatal: { label: "Prenatal and postnatal care", group: "Maternity" },
  fertility_treatment: { label: "Fertility treatment", group: "Maternity" },
  book: { label: "Books, journals, magazines", group: "Lifestyle" },
  computer_device: { label: "Computer, laptop, tablet, phone", group: "Lifestyle" },
  device_accessory: { label: "Device accessory", group: "Lifestyle" },
  extended_warranty: { label: "Extended warranty", group: "Lifestyle" },
  internet_bill: { label: "Internet subscription", group: "Lifestyle" },
  skills_course: { label: "Skills or personal development course", group: "Education" },
  tertiary_education_fee: { label: "Tertiary education fee", group: "Education" },
  stationery: { label: "Stationery", group: "Education" },
  sports_membership: { label: "Gym or sports membership", group: "Sports" },
  sports_facility_fee: { label: "Sports facility rental or entry", group: "Sports" },
  sports_competition_fee: { label: "Sports competition fee", group: "Sports" },
  sports_equipment: { label: "Sports equipment", group: "Sports" },
  sports_attire: { label: "Sports attire and footwear", group: "Sports" },
  childcare_fee: { label: "Childcare or kindergarten fee", group: "Family" },
  breastfeeding_equipment: { label: "Breastfeeding equipment", group: "Family" },
  disability_equipment: { label: "Disability support equipment", group: "Family" },
  ev_charging: { label: "EV charging", group: "Green" },
  home_green_equipment: { label: "Compost machine, food waste grinder, home CCTV", group: "Green" },
  tourist_attraction_entry: { label: "Tourist attraction entry", group: "Tourism and culture" },
  cultural_event_ticket: { label: "Cultural event ticket", group: "Tourism and culture" },
  parking: { label: "Parking", group: "Other" },
  other: { label: "Other", group: "Other" },
};

export const expenseTypeList = EXPENSE_TYPES.map((value) => ({ value, ...EXPENSE_TYPE_INFO[value] }));

const BENEFIT_CATEGORIES = opts(
  ["outpatient_gp", "Outpatient GP"],
  ["specialist", "Specialist"],
  ["dental", "Dental"],
  ["optical", "Optical"],
  ["health_screening", "Health screening"],
  ["vaccination", "Vaccination"],
  ["mental_health", "Mental health"],
  ["maternity", "Maternity"],
  ["wellness_fitness", "Wellness and fitness"],
  ["flexi_lifestyle", "Flexi / lifestyle"],
  ["childcare", "Childcare"],
  ["family_care", "Family care"],
  ["professional_development", "Professional development"],
  ["hospitalisation", "Hospitalisation"],
  ["other", "Other"]
);

const EMPLOYMENT_TYPES = opts(
  ["permanent_confirmed", "Permanent (confirmed)"],
  ["probation", "Probation"],
  ["contract_12m_plus", "Contract, 12 months or more"],
  ["intern_or_short_contract", "Intern or short contract"]
);

const DOCUMENT_TYPES = opts(
  ["receipt", "Receipt"],
  ["tax_invoice", "Tax invoice"],
  ["official_receipt", "Official receipt"],
  ["hospital_bill", "Hospital bill"],
  ["quotation", "Quotation"],
  ["payment_slip", "Payment slip"],
  ["not_a_receipt", "Not a receipt"]
);

const FLAG_OPTIONS = opts(
  ["prescribed", "Prescribed"],
  ["accidentRelated", "Accident-related"],
  ["cosmetic", "Cosmetic"],
  ["seriousDisease", "Serious disease"],
  ["cancerTreatment", "Cancer treatment"],
  ["learningDisability", "Learning disability"],
  ["panelProvider", "Panel provider"],
  ["registeredProvider", "Registered provider"]
);

// ---------------------------------------------------------------------------
// Company handbook
// ---------------------------------------------------------------------------

export const companyGroups: CatalogGroup[] = [
  { id: "employer", label: "Employer" },
  { id: "benefit_year", label: "Benefit year" },
  { id: "claims", label: "Claims and deadlines" },
  { id: "coordination", label: "Coordination" },
  { id: "eligibility", label: "Eligibility", repeatable: "eligibility.rules" },
  { id: "dependants", label: "Dependants" },
  { id: "exclusions", label: "General exclusions", repeatable: "generalExclusions" },
  { id: "benefit", label: "Benefits", repeatable: "benefits" },
  { id: "tax", label: "Tax note" },
];

export const companyCatalog: CatalogEntry[] = [
  // Employer
  { group: "employer", path: "employer.name", label: "Employer name", help: "Company name as printed on the handbook.", control: "text" },
  { group: "employer", path: "employer.registrationNo", label: "Company registration no.", help: "SSM number, if shown.", control: "text" },
  { group: "employer", path: "employer.claimsEmail", label: "HR claims email", help: "Where claims are sent.", control: "text" },
  { group: "employer", path: "employer.claimsPortal", label: "Claims portal", help: "Name or link of the claims system.", control: "text" },

  // Benefit year
  {
    group: "benefit_year", path: "benefitYear.basis", label: "Basis", control: "select",
    help: "How the benefit year is counted.",
    options: opts(["calendar", "Calendar year"], ["employment_anniversary", "Employment anniversary"], ["custom", "Custom dates"]),
  },
  { group: "benefit_year", path: "benefitYear.start", label: "Start date", help: "First day of the benefit year.", control: "date" },
  { group: "benefit_year", path: "benefitYear.end", label: "End date", help: "Last day of the benefit year.", control: "date" },
  { group: "benefit_year", path: "benefitYear.carryForward", label: "Carry forward unused balance", help: "Can unused limits move to next year?", control: "boolean" },

  // Claims and deadlines
  { group: "claims", path: "claimRules.submissionWindowDays", label: "Submission window", help: "Days after the receipt date to submit a claim.", control: "integer", unit: "days" },
  { group: "claims", path: "claimRules.yearEndCutoff", label: "Year-end cut-off", help: "Last day to submit claims for this benefit year.", control: "date" },
  { group: "claims", path: "claimRules.paymentSchedule", label: "Payment schedule", help: "When approved claims are paid, e.g. with the next payroll.", control: "text" },
  { group: "claims", path: "claimRules.requiredReceiptFields", label: "Required receipt fields", help: "What an acceptable receipt must show.", control: "list-text" },
  { group: "claims", path: "claimRules.rejectedDocumentTypes", label: "Rejected document types", help: "Documents HR will not accept as proof.", control: "multiselect", options: DOCUMENT_TYPES },

  // Coordination
  {
    group: "coordination", path: "coordination", label: "Who pays first", control: "select",
    help: "When insurance also covers an expense, which one you must claim first.",
    options: opts(["insurance_first", "Insurance first"], ["company_first", "Company first"]),
  },

  // Eligibility
  { group: "eligibility", path: "eligibility.rules[].employmentType", label: "Employment type", help: "Who this rule applies to.", control: "select", options: EMPLOYMENT_TYPES },
  { group: "eligibility", path: "eligibility.rules[].eligibleBenefitIds", label: "Eligible benefits", help: "All benefits, or pick a list.", control: "multiselect" },
  { group: "eligibility", path: "eligibility.rules[].note", label: "Note", help: "Any extra condition.", control: "text" },
  {
    group: "eligibility", path: "eligibility.proration", label: "Pro-ration", control: "select",
    help: "How limits are reduced for people who join mid-year.",
    options: opts(["none", "None"], ["full_months_remaining_div_12", "Full months remaining ÷ 12"]),
  },

  // Dependants
  { group: "dependants", path: "dependants.spouseCovered", label: "Spouse covered", help: "Is the spouse a covered dependant?", control: "boolean" },
  { group: "dependants", path: "dependants.childMaxAge", label: "Child max age", help: "Children up to this age are covered.", control: "integer", unit: "years" },
  { group: "dependants", path: "dependants.childMaxAgeStudying", label: "Child max age if studying", help: "Older limit for children in full-time study.", control: "integer", unit: "years" },
  { group: "dependants", path: "dependants.parentsCoveredOnlyBy", label: "Benefits that cover parents", help: "Parents are only covered by these benefits.", control: "multiselect" },

  // General exclusions
  { group: "exclusions", path: "generalExclusions[].text", label: "Rule", help: "Shown as the reason when an item is excluded.", control: "text" },
  { group: "exclusions", path: "generalExclusions[].expenseTypes", label: "Excluded expense types", help: "Line items of these types are not reimbursed.", control: "expenseTypes" },
  { group: "exclusions", path: "generalExclusions[].flags", label: "Excluded when", help: "e.g. cosmetic, over-the-counter.", control: "multiselect", options: FLAG_OPTIONS },
  { group: "exclusions", path: "generalExclusions[].exceptWhen", label: "Except when", help: "e.g. allowed when accident-related.", control: "multiselect", options: FLAG_OPTIONS },

  // Each benefit
  { group: "benefit", path: "benefits[].name", label: "Name", help: "Benefit name as in the handbook.", control: "text" },
  { group: "benefit", path: "benefits[].handbookRef", label: "Handbook ref", help: "Section number, e.g. 7.4.", control: "text" },
  { group: "benefit", path: "benefits[].category", label: "Category", help: "Type of benefit.", control: "select", options: BENEFIT_CATEGORIES },
  { group: "benefit", path: "benefits[].enabled", label: "Enabled", help: "Turn off benefits the company does not reimburse.", control: "boolean" },
  { group: "benefit", path: "benefits[].coveredRelationships", label: "Covered persons", help: "Who can claim this benefit.", control: "relationships" },
  { group: "benefit", path: "benefits[].childMaxAge", label: "Child max age override", help: "Overrides the general child age for this benefit.", control: "integer", unit: "years" },
  {
    group: "benefit", path: "benefits[].limitScope", label: "Limit scope", control: "select",
    help: "Family: one shared pool. Per person: each person has their own limit. Employee: only the employee.",
    options: opts(["family", "Family pool"], ["per_person", "Per person"], ["employee", "Employee only"]),
  },
  { group: "benefit", path: "benefits[].annualLimitSen", label: "Annual limit", help: "Leave empty for no annual cap.", control: "money", unit: "RM" },
  { group: "benefit", path: "benefits[].perVisitLimitSen", label: "Per-visit cap", help: "Most paid for one receipt or visit.", control: "money", unit: "RM" },
  { group: "benefit", path: "benefits[].nonPanelPerVisitLimitSen", label: "Non-panel per-visit cap", help: "Cap per visit at non-panel providers.", control: "money", unit: "RM" },
  { group: "benefit", path: "benefits[].perMonthLimitSen", label: "Per-month cap", help: "e.g. childcare RM150 a month.", control: "money", unit: "RM" },
  { group: "benefit", path: "benefits[].perEventLimitSen", label: "Per-event cap", help: "e.g. maternity per confinement.", control: "money", unit: "RM" },
  { group: "benefit", path: "benefits[].maxEventsLifetime", label: "Max events (lifetime)", help: "e.g. up to 3 confinements.", control: "integer" },
  { group: "benefit", path: "benefits[].maxPersons", label: "Max persons", help: "e.g. childcare for up to 2 children.", control: "integer" },
  { group: "benefit", path: "benefits[].frequency", label: "Frequency rules", help: "e.g. 1 pair of spectacles every 2 years, for adults only.", control: "list-text" },
  { group: "benefit", path: "benefits[].coveredExpenseTypes", label: "Covered expense types", help: "Line items this benefit pays for.", control: "expenseTypes" },
  { group: "benefit", path: "benefits[].excludedExpenseTypes", label: "Excluded expense types", help: "Line items this benefit never pays for.", control: "expenseTypes" },
  { group: "benefit", path: "benefits[].conditions", label: "Conditions", help: "Checklist shown with each claim, e.g. referral letter required.", control: "list-text" },
  { group: "benefit", path: "benefits[].requiresPreApproval", label: "Requires pre-approval", help: "HR must approve before the expense.", control: "boolean" },
  { group: "benefit", path: "benefits[].effectiveFrom", label: "Effective from", help: "Expenses before this date are not covered.", control: "date" },
  { group: "benefit", path: "benefits[].relationshipEffectiveFrom", label: "Per-person start dates", help: "e.g. children covered from 1 Jul 2026.", control: "date" },
  { group: "benefit", path: "benefits[].notes", label: "Notes", help: "Anything else worth remembering.", control: "text" },
  { group: "benefit", path: "benefits[].source", label: "Source citations", help: "Where in your documents this came from.", control: "list-text", readOnly: true },
  { group: "benefit", path: "benefits[].confidence", label: "AI confidence", help: "How sure ILMU AI was (1 = you typed or confirmed it).", control: "percent", readOnly: true },

  // Tax note
  { group: "tax", path: "taxNote", label: "Tax note", help: "Anything the handbook says about tax.", control: "text" },
];

// ---------------------------------------------------------------------------
// Insurance package
// ---------------------------------------------------------------------------

export const insuranceGroups: CatalogGroup[] = [
  { id: "policy", label: "Policy" },
  { id: "policy_year", label: "Policy year" },
  { id: "insured", label: "Insured persons", repeatable: "insuredPersons" },
  { id: "limits", label: "Limits" },
  { id: "coinsurance", label: "Co-insurance" },
  { id: "limit_groups", label: "Shared limit groups", repeatable: "limitGroups" },
  { id: "waiting", label: "Waiting periods", repeatable: "waitingPeriods" },
  { id: "item", label: "Benefit items", repeatable: "benefits" },
  { id: "exclusions", label: "Exclusions", repeatable: "exclusions" },
  { id: "claims", label: "Claims" },
  { id: "riders", label: "Riders not purchased" },
];

export const insuranceCatalog: CatalogEntry[] = [
  // Policy
  { group: "policy", path: "insurer", label: "Insurer", help: "Insurance company name.", control: "text" },
  { group: "policy", path: "planName", label: "Plan name", help: "Product name.", control: "text" },
  { group: "policy", path: "planCode", label: "Plan code", help: "Plan or room-and-board code.", control: "text" },
  { group: "policy", path: "policyNo", label: "Policy number", help: "From the policy schedule.", control: "text" },
  { group: "policy", path: "policyOwner", label: "Policy owner", help: "Person who owns the policy.", control: "text" },

  // Policy year
  { group: "policy_year", path: "policyYear.start", label: "Start date", help: "First day of the current policy year.", control: "date" },
  { group: "policy_year", path: "policyYear.end", label: "End date", help: "Last day of the current policy year.", control: "date" },
  { group: "policy_year", path: "policyYear.renewsOn", label: "Renews on", help: "Renewal day each year.", control: "month-day" },

  // Insured persons
  { group: "insured", path: "insuredPersons[].name", label: "Name", help: "Pick from your family or type the name.", control: "text" },
  { group: "insured", path: "insuredPersons[].relationship", label: "Relationship", help: "Relationship to you.", control: "select", options: RELATIONSHIPS },
  { group: "insured", path: "insuredPersons[].dob", label: "Date of birth", help: "As on the schedule.", control: "date" },
  { group: "insured", path: "insuredPersons[].coverStart", label: "Cover start date", help: "Waiting periods count from this date.", control: "date" },
  { group: "insured", path: "insuredPersons[].cardNo", label: "Medical card no.", help: "Shown on the medical card.", control: "text" },

  // Limits
  { group: "limits", path: "overallAnnualLimitSen", label: "Overall annual limit", help: "Leave empty for no limit.", control: "money", unit: "RM" },
  { group: "limits", path: "lifetimeLimitSen", label: "Lifetime limit", help: "Leave empty for no limit.", control: "money", unit: "RM" },
  { group: "limits", path: "deductibleSen", label: "Deductible", help: "Amount you pay before the insurer pays.", control: "money", unit: "RM" },

  // Co-insurance
  { group: "coinsurance", path: "coInsurance.percent", label: "Co-insurance", help: "Share of each eligible bill you pay.", control: "percent", unit: "%" },
  { group: "coinsurance", path: "coInsurance.capPerYearSen", label: "Co-insurance annual cap", help: "Most you pay in co-insurance a year.", control: "money", unit: "RM" },
  { group: "coinsurance", path: "benefits[].coInsuranceApplies", label: "Applies to item", help: "Turn on for each hospitalisation item it applies to.", control: "boolean" },

  // Shared limit groups
  { group: "limit_groups", path: "limitGroups[].id", label: "Id", help: "Short id, e.g. opd_rider.", control: "text" },
  { group: "limit_groups", path: "limitGroups[].name", label: "Name", help: "e.g. Outpatient Rider.", control: "text" },
  { group: "limit_groups", path: "limitGroups[].annualLimitSen", label: "Annual limit", help: "Shared cap across the items in this group.", control: "money", unit: "RM" },

  // Waiting periods
  {
    group: "waiting", path: "waitingPeriods[].kind", label: "Kind", control: "select",
    help: "What the waiting period applies to.",
    options: opts(["accident", "Accident"], ["illness", "Illness"], ["specified_illness", "Specified illness"], ["pre_existing", "Pre-existing condition"]),
  },
  { group: "waiting", path: "waitingPeriods[].days", label: "Days", help: "Days from cover start.", control: "integer", unit: "days" },
  { group: "waiting", path: "waitingPeriods[].conditions", label: "Conditions", help: "The specified illnesses, if listed.", control: "list-text" },

  // Benefit items
  { group: "item", path: "benefits[].name", label: "Name", help: "As in the schedule of benefits.", control: "text" },
  { group: "item", path: "benefits[].scheduleNo", label: "Schedule no.", help: "Item number in the schedule.", control: "text" },
  {
    group: "item", path: "benefits[].group", label: "Group", control: "select",
    help: "Which part of the policy this item belongs to.",
    options: opts(["hospitalisation", "Hospitalisation"], ["outpatient_rider", "Outpatient rider"], ["accident", "Accident"], ["special_outpatient", "Special outpatient"]),
  },
  { group: "item", path: "benefits[].enabled", label: "Enabled", help: "Turn off items that are not covered.", control: "boolean" },
  { group: "item", path: "benefits[].expenseTypes", label: "Expense types", help: "Line items this item pays for.", control: "expenseTypes" },
  {
    group: "item", path: "benefits[].limitType", label: "Limit type", control: "select",
    help: "How the limit is counted.",
    options: opts(["as_charged", "As charged"], ["per_day", "Per day"], ["per_visit", "Per visit"], ["per_year", "Per year"], ["per_disability", "Per disability"]),
  },
  { group: "item", path: "benefits[].limitSen", label: "Limit", help: "Empty when as charged.", control: "money", unit: "RM" },
  { group: "item", path: "benefits[].maxDaysPerYear", label: "Max days per year", help: "e.g. room and board up to 180 days.", control: "integer", unit: "days" },
  { group: "item", path: "benefits[].annualLimitSen", label: "Annual limit", help: "Yearly cap for this item.", control: "money", unit: "RM" },
  { group: "item", path: "benefits[].limitGroupId", label: "Shared limit group", help: "Counts towards this shared cap.", control: "select" },
  { group: "item", path: "benefits[].copay.panelPercent", label: "Co-payment (panel)", help: "Share you pay at panel providers.", control: "percent", unit: "%" },
  { group: "item", path: "benefits[].copay.nonPanelPercent", label: "Co-payment (non-panel)", help: "Share you pay at non-panel providers.", control: "percent", unit: "%" },
  { group: "item", path: "benefits[].requires", label: "Requires", help: "e.g. accident-related, serious disease.", control: "multiselect", options: FLAG_OPTIONS },
  { group: "item", path: "benefits[].timeWindow.daysBeforeAdmission", label: "Days before admission", help: "Pre-hospital treatment window.", control: "integer", unit: "days" },
  { group: "item", path: "benefits[].timeWindow.daysAfterDischarge", label: "Days after discharge", help: "Post-hospital treatment window.", control: "integer", unit: "days" },
  { group: "item", path: "benefits[].timeWindow.hoursAfterAccident", label: "Hours after accident", help: "Emergency treatment window.", control: "integer", unit: "hours" },
  { group: "item", path: "benefits[].source", label: "Source citations", help: "Where in your documents this came from.", control: "list-text", readOnly: true },
  { group: "item", path: "benefits[].confidence", label: "AI confidence", help: "How sure ILMU AI was (1 = you typed or confirmed it).", control: "percent", readOnly: true },

  // Exclusions
  { group: "exclusions", path: "exclusions[].text", label: "Rule", help: "Shown as the reason when an item is excluded.", control: "text" },
  { group: "exclusions", path: "exclusions[].expenseTypes", label: "Excluded expense types", help: "Line items of these types are not covered.", control: "expenseTypes" },
  { group: "exclusions", path: "exclusions[].flags", label: "Excluded when", help: "e.g. cosmetic.", control: "multiselect", options: FLAG_OPTIONS },
  { group: "exclusions", path: "exclusions[].exceptWhen", label: "Except when", help: "e.g. routine dental excluded except accident-related.", control: "multiselect", options: FLAG_OPTIONS },

  // Claims
  { group: "claims", path: "claimRules.submissionWindowDays", label: "Submission window", help: "Days to submit a claim.", control: "integer", unit: "days" },
  {
    group: "claims", path: "claimRules.windowStartsFrom", label: "Window starts from", control: "select",
    help: "When the submission window starts.",
    options: opts(["treatment_or_discharge", "Treatment or discharge date"]),
  },
  { group: "claims", path: "claimRules.channels", label: "Channels", help: "How to submit, e.g. app, email.", control: "list-text" },
  { group: "claims", path: "claimRules.requiredDocuments", label: "Required documents", help: "What to attach to a claim.", control: "list-text" },

  // Riders
  { group: "riders", path: "ridersNotPurchased", label: "Riders not purchased", help: "Optional riders this policy does not have.", control: "list-text" },
];

export function catalogFor(kind: "company" | "insurance") {
  return {
    kind,
    groups: kind === "company" ? companyGroups : insuranceGroups,
    entries: kind === "company" ? companyCatalog : insuranceCatalog,
    expenseTypes: expenseTypeList,
    relationships: RELATIONSHIPS,
  };
}

/** Human label for a config path, e.g. "benefits.optical.annualLimitSen" -> "Annual limit". */
export function labelForPath(kind: "company" | "insurance", path: string): string {
  const entries = kind === "company" ? companyCatalog : insuranceCatalog;
  const parts = path.split(".");
  // Try "a.b.c" first, then "list[].rest" for repeatable lists addressed by id or index.
  const direct = entries.find((e) => e.path === path);
  if (direct) return direct.label;
  for (let i = 1; i < parts.length; i++) {
    const listPath = parts.slice(0, i).join(".");
    const rest = parts.slice(i + 1).join(".");
    const hit = entries.find((e) => e.path === `${listPath}[].${rest}`);
    if (hit) return hit.label;
  }
  return parts[parts.length - 1];
}
