/**
 * Prompts for reading company handbooks and insurance policies with ILMU AI.
 * The `{{...}}` slots in the spec are filled here: expense types with labels, the uploaded
 * document list, and the TypeScript schema sections copied from config/policyTypes.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { SERVER_ROOT } from "../config/env.js";
import { expenseTypeList } from "../config/policyCatalog.js";
import type { PolicyKind } from "../services/policyStore.js";
import type { UploadedDoc } from "./normalizePolicy.js";

let typesSource: string | null = null;

/** Sections of policyTypes.ts, keyed by their banner title (e.g. "Shared vocabulary"). */
function typeSections(): Map<string, string> {
  typesSource ??= readFileSync(path.join(SERVER_ROOT, "src", "config", "policyTypes.ts"), "utf8").replace(/\r\n/g, "\n");
  const banner = /\/\/ -{10,}\n\/\/ (.+)\n\/\/ -{10,}\n/g;
  const sections = new Map<string, string>();
  const marks = [...typesSource.matchAll(banner)];
  marks.forEach((m, i) => {
    const start = m.index! + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index! : typesSource!.length;
    sections.set(m[1].trim(), typesSource!.slice(start, end).trim());
  });
  return sections;
}

function schemaText(kind: PolicyKind): string {
  const s = typeSections();
  const shared = s.get("Shared vocabulary") ?? "";
  if (kind === "company") {
    const documentType =
      'export type DocumentType = "receipt" | "tax_invoice" | "official_receipt" | "hospital_bill" | "quotation" | "payment_slip" | "not_a_receipt";';
    return [shared, s.get("Company handbook configuration") ?? "", documentType].join("\n\n");
  }
  return [shared, s.get("Insurance package configuration") ?? ""].join("\n\n");
}

function expenseTypesWithLabels(): string {
  return expenseTypeList.map((t) => `${t.value} (${t.label})`).join(", ");
}

function documentList(docs: UploadedDoc[]): string {
  return docs
    .map(
      (d, i) =>
        `${i + 1}. id: ${d.id} | fileName: ${d.fileName} | precedence: ${d.precedence} | issuedOn: ${d.issuedOn ?? "unknown"}`
    )
    .join("\n");
}

const COMPANY_SYSTEM = `You are a meticulous benefits analyst for Malaysian employers. You read company handbooks, HR memos and benefit summaries and convert them into a precise JSON configuration for a rules engine.

Return JSON only: one object matching the CompanyPolicy schema below, plus two extra top-level keys "conflicts" and "missing".

Rules:
1. Use only facts stated in the documents. Never invent limits, dates or rules. Omit optional fields (marked ?) when not stated or not applicable; do not add them to "missing". For required values that are not stated, use null and add their paths to "missing" with a short reason. Never guess a required value.
2. Money: integer sen (RM1.00 = 100). "RM1,500" -> 150000. Percent: integer 0-100. Dates: YYYY-MM-DD.
3. Documents are given in increasing precedence. When documents disagree, the document that is later-dated, says it amends or prevails, or has higher precedence wins. Put the winning value in the config and record every disagreement in "conflicts" as {path, values:[{value, documentId, quote}], chosen, reason}.
4. For each benefit, choose coveredExpenseTypes and excludedExpenseTypes only from this list: {{EXPENSE_TYPES_WITH_LABELS}}. Choose coveredRelationships from: self, spouse, child, parent, grandparent.
5. limitScope: "family" when one limit is shared by the employee and dependants, "per_person" when each person has their own limit, "employee" when only the employee's own expenses count or the benefit is an employee allowance.
6. Every benefit, claimRules, eligibility, dependants and each general exclusion must include "source": [{documentId, fileName, page, quote}] where quote is copied verbatim (max 200 characters) and page is the 1-based page number, and "confidence" between 0 and 1.
7. coordination: "insurance_first" if the employee must claim insurance before the company, "company_first" if the company pays first, otherwise "company_first" and add a "missing" note.
8. Keep benefits that the documents say are NOT reimbursed (for example hospitalisation covered by a separate group policy) as enabled:false with the reason in conditions.
9. Do not add commentary outside the JSON.

Document ids for citations (the attachments are in this same order):
{{DOCUMENT_LIST}}

CompanyPolicy schema (TypeScript):
{{SCHEMA}}`;

const INSURANCE_SYSTEM = `You are a meticulous insurance policy analyst for Malaysian medical insurance. You read policy wordings, policy schedules and endorsements and convert them into a precise JSON configuration for a rules engine.

Return JSON only: one object matching the InsurancePolicy schema below, plus two extra top-level keys "conflicts" and "missing".

Rules:
1. Use only facts stated in the documents. Never invent limits, dates or rules. Omit optional fields (marked ?) when not stated or not applicable; do not add them to "missing". For required values that are not stated, use null and add their paths to "missing" with a short reason. Never guess a required value.
2. Money: integer sen (RM1.00 = 100). "RM1,500" -> 150000. Percent: integer 0-100. Dates: YYYY-MM-DD.
3. Documents are given in increasing precedence. When documents disagree, the document that is later-dated, says it amends or prevails, or has higher precedence wins. Put the winning value in the config and record every disagreement in "conflicts" as {path, values:[{value, documentId, quote}], chosen, reason}.
4. For each benefit item, choose expenseTypes only from this list: {{EXPENSE_TYPES_WITH_LABELS}}. Choose relationships from: self, spouse, child, parent, grandparent.
5. Limit types: as_charged when the schedule says As Charged; per_day for room and board; per_visit for outpatient visits; per_year for annual caps. Put shared caps (for example an outpatient rider's overall limit) in limitGroups and reference them with limitGroupId.
6. Every benefit item, claimRules and each exclusion must include "source": [{documentId, fileName, page, quote}] where quote is copied verbatim (max 200 characters) and page is the 1-based page number, and "confidence" between 0 and 1.
7. Record co-insurance, deductible, co-payment (panel and non-panel), waiting periods and the claim submission window exactly as stated. Insured persons come only from the policy schedule. Optional plan codes, card numbers, schedule numbers, waiting-period conditions and requires flags may be omitted. Include only explicitly stated timeWindow fields: do not request daysAfterDischarge or hoursAfterAccident for a pre-hospitalisation benefit, or daysBeforeAdmission for a post-hospitalisation benefit, unless stated.
8. Exclusions: list each general exclusion with the expense types it excludes and any exception (exceptWhen), for example routine dental excluded except accident-related.
9. Keep benefit items that the documents list but do not cover for this plan as enabled:false.
10. Cancer-only benefits require cancerTreatment:true, not the general seriousDisease flag, which also includes non-cancer illnesses.
11. Do not add commentary outside the JSON.

Document ids for citations (the attachments are in this same order):
{{DOCUMENT_LIST}}

InsurancePolicy schema (TypeScript):
{{SCHEMA}}`;

export function buildPolicyPrompts(
  kind: PolicyKind,
  docs: UploadedDoc[],
  todayIso: string
): { system: string; user: string } {
  const template = kind === "company" ? COMPANY_SYSTEM : INSURANCE_SYSTEM;
  const system = template
    .replace("{{EXPENSE_TYPES_WITH_LABELS}}", expenseTypesWithLabels())
    .replace("{{DOCUMENT_LIST}}", documentList(docs))
    .replace("{{SCHEMA}}", schemaText(kind));
  const typeName = kind === "company" ? "CompanyPolicy" : "InsurancePolicy";
  const user = `Read all attached documents together and return the ${typeName} JSON with "conflicts" and "missing". Today's date is ${todayIso}.`;
  return { system, user };
}
