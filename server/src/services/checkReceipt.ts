import { taxSaving } from "./taxSavings.js";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { AppError } from "../lib/errors.js";
import { matchMember } from "../domain/matchMember.js";
import { getReliefTable, marginalTaxRatePercent } from "../config/reliefs.js";
import type { CompanyPolicy, InsurancePolicy } from "../config/policyTypes.js";
import {
  companyPeriodKey,
  allocate,
  emptyUsage,
  insuranceBenefitFor,
  insuranceClaimKey,
  insurancePeriod,
  runCheck,
  type CheckResult,
  type EngineInput,
  type LockedClaim,
  type LockedRelief,
  type UsageSnapshot,
} from "../engine/index.js";
import { getActiveVersion } from "./policyStore.js";
import {
  getLineItems,
  getMember,
  getReceiptRow,
  insuranceMemberIds,
  memberView,
  receiptDateIssues,
  reviewIssues,
  totalExplained,
  type LineItemRow,
  type ReceiptRow,
} from "./receipts.js";

interface UserRow {
  employment_type: string;
  employment_start_date: string | null;
  est_annual_chargeable_income_sen: number;
}

/**
 * Line items as the engine sees them: what was actually paid for each. A gap between the items
 * and the total that the receipt's discount, tax and rounding explain is spread over the items
 * in proportion, so claims and relief use the amount paid and the items add up to the total.
 */
// ponytail: a bill-level discount or tax is split pro rata; a discount printed against one item
// is spread too. Store a per-item discount if a payer ever needs the exact split.
const engineLineItems = (items: LineItemRow[], r: ReceiptRow): EngineInput["receipt"]["lineItems"] => {
  const amounts = items.map((li) => li.amount_sen);
  const sum = amounts.reduce((a, b) => a + b, 0);
  const gap = r.total_sen - sum;
  const shift = gap !== 0 && totalExplained(r, sum) ? allocate(Math.abs(gap), amounts) : amounts.map(() => 0);
  return items.map((li, i) => ({
    id: li.id,
    description: li.description,
    quantity: li.quantity,
    unitPriceSen: li.unit_price_sen,
    amountSen: li.amount_sen + Math.sign(gap) * shift[i],
    expenseType: li.expense_type,
    flags: JSON.parse(li.flags_json),
  }));
};

/** Recover a claim's original payments using the policy and check saved on that claim. */
function insuranceAllocations(claim: {
  receipt_id: number; check_id: number | null; policy_version_id: number | null; benefit_id: string | null;
}): LockedClaim["allocations"] {
  const check = db.prepare("SELECT result_json FROM check_results WHERE id = ?").get(claim.check_id) as { result_json: string } | undefined;
  const version = db.prepare("SELECT config_json FROM policy_versions WHERE id = ?").get(claim.policy_version_id) as { config_json: string } | undefined;
  if (!check || !version) return undefined;
  const config = JSON.parse(version.config_json) as InsurancePolicy;
  const r = getReceiptRow(claim.receipt_id)!;
  const receipt = {
    documentType: r.document_type as EngineInput["receipt"]["documentType"],
    lineItems: engineLineItems(getLineItems(claim.receipt_id), r),
  };
  return (JSON.parse(check.result_json) as CheckResult).lineItems.flatMap((li) => {
    const item = receipt.lineItems.find((it) => it.id === li.lineItemId);
    const benefit = li.insuranceBenefitId
      ? config.benefits.find((b) => b.id === li.insuranceBenefitId)
      : item && insuranceBenefitFor(config, receipt, item);
    return benefit && insuranceClaimKey(benefit) === claim.benefit_id && li.insuranceSen > 0
      ? [{ lineItemId: li.lineItemId, benefitId: benefit.id, amountSen: li.insuranceSen }]
      : [];
  });
}

function companyAllocations(claim: {
  check_id: number | null; policy_version_id: number | null; benefit_id: string | null; amount_sen: number;
}): LockedClaim["allocations"] {
  const check = db.prepare("SELECT result_json FROM check_results WHERE id = ?").get(claim.check_id) as { result_json: string } | undefined;
  const version = db.prepare("SELECT config_json FROM policy_versions WHERE id = ?").get(claim.policy_version_id) as { config_json: string } | undefined;
  if (!check || !version) return undefined;
  const benefit = (JSON.parse(version.config_json) as CompanyPolicy).benefits.find((b) => b.id === claim.benefit_id);
  const lines = (JSON.parse(check.result_json) as CheckResult).lineItems.filter((li) => li.companySen > 0 && (
    li.companyBenefitId ? li.companyBenefitId === claim.benefit_id : benefit?.coveredExpenseTypes.includes(li.expenseType as LineItemRow["expense_type"])
  ));
  const parts = allocate(claim.amount_sen, lines.map((li) => li.companySen));
  return lines.map((li, i) => ({ lineItemId: li.lineItemId, benefitId: claim.benefit_id!, amountSen: parts[i] }));
}

/** Usage by other receipts in the periods this receipt falls in. */
export function buildUsage(
  receiptId: number,
  memberId: number,
  date: string,
  company: CompanyPolicy | null,
  insurance: InsurancePolicy | null
): UsageSnapshot {
  const u = emptyUsage();
  const uid = currentUserId();
  const ACTIVE = "('pending','submitted','paid')";

  if (company) {
    const period = companyPeriodKey(company);
    const rows = db
      .prepare(
        `SELECT pool_key, month_key, benefit_id, member_id, amount_sen FROM claims
          WHERE user_id = ? AND channel = 'company' AND period_key = ? AND status IN ${ACTIVE} AND receipt_id <> ?`
      )
      .all(uid, period, receiptId) as { pool_key: string; month_key: string | null; benefit_id: string | null; member_id: number | null; amount_sen: number }[];
    for (const r of rows) {
      u.company[r.pool_key] = (u.company[r.pool_key] ?? 0) + r.amount_sen;
      if (r.month_key) {
        const k = `${r.pool_key}|${r.month_key}`;
        u.companyMonth[k] = (u.companyMonth[k] ?? 0) + r.amount_sen;
      }
      if (r.benefit_id && r.member_id != null) {
        const list = (u.companyMembers[r.benefit_id] ??= []);
        if (!list.includes(r.member_id)) list.push(r.member_id);
      }
    }
    // Frequency rules: earlier receipts for this member, this benefit, with an item of the rule's types,
    // inside the look-back window (the rule's number of benefit years, ending with this one).
    for (const b of company.benefits) {
      (b.frequency ?? []).forEach((f, i) => {
        const since = `${Number(company.benefitYear.start.slice(0, 4)) - (f.periodYears - 1)}${company.benefitYear.start.slice(4)}`;
        const placeholders = f.expenseTypes.map(() => "?").join(",");
        const n = db
          .prepare(
            `SELECT COUNT(DISTINCT c.receipt_id) AS n FROM claims c JOIN receipts r ON r.id = c.receipt_id
              WHERE c.user_id = ? AND c.channel = 'company' AND c.benefit_id = ? AND c.member_id = ? AND c.status IN ${ACTIVE}
                AND c.receipt_id <> ? AND r.receipt_date >= ?
                AND EXISTS (SELECT 1 FROM receipt_line_items li WHERE li.receipt_id = r.id AND li.expense_type IN (${placeholders}))`
          )
          .get(uid, b.id, memberId, receiptId, since, ...f.expenseTypes) as { n: number };
        u.frequency[`${b.id}#${i}`] = n.n;
      });
    }
  }

  if (insurance) {
    const member = getMember(memberId);
    const insured = member && insurance.insuredPersons.find((p) => matchMember(p.name, [memberView(member)]));
    const sharedMembers = new Set(insured ? insuranceMemberIds(insurance, insured) : [memberId]);
    const period = insurancePeriod(insurance, date).key;
    const rows = db
      .prepare(
        `SELECT receipt_id, check_id, policy_version_id, pool_key, benefit_id, member_id, amount_sen, insured_share_sen FROM claims
          WHERE user_id = ? AND channel = 'insurance' AND period_key = ? AND status IN ${ACTIVE} AND receipt_id <> ?`
      )
      .all(uid, period, receiptId) as { receipt_id: number; check_id: number | null; policy_version_id: number | null; pool_key: string; benefit_id: string | null; member_id: number | null; amount_sen: number; insured_share_sen: number }[];
    for (const r of rows) {
      const usageMemberId = r.member_id != null && sharedMembers.has(r.member_id) ? memberId : r.member_id;
      const claimPool = r.pool_key.replace(/:member:\d+$/, `:member:${usageMemberId}`);
      u.insurance[claimPool] = (u.insurance[claimPool] ?? 0) + r.amount_sen;
      // A claim can consume both an individual benefit limit and a shared limit.
      // Hospital claims combine benefits, so recover each benefit's actual payment.
      const allocations = r.benefit_id === "hospitalisation"
        ? insuranceAllocations(r) ?? []
        : r.benefit_id ? [{ benefitId: r.benefit_id, amountSen: r.amount_sen }] : [];
      for (const a of allocations) {
        const benefit = insurance.benefits.find((b) => b.id === a.benefitId);
        for (const id of new Set([a.benefitId, benefit?.limitGroupId])) {
          if (!id) continue;
          const pool = `insurance:${id}:member:${usageMemberId}`;
          if (pool !== claimPool) u.insurance[pool] = (u.insurance[pool] ?? 0) + a.amountSen;
        }
      }
      if (r.member_id != null && sharedMembers.has(r.member_id)) {
        u.insuranceOverallUsed += r.amount_sen;
        if (r.benefit_id === "hospitalisation") u.coInsuranceUsed += r.insured_share_sen;
      }
    }
  }

  // Smart Ledger: relief from an entry with no receipt file is only "possible", so it does
  // not use up pool limits; a forgotten hand-added entry never blocks a real receipt.
  const ya = Number(date.slice(0, 4));
  const reliefRows = db
    .prepare(
      `SELECT pool_code, item_code, amount_sen FROM tax_relief_records
        WHERE user_id = ? AND ya = ? AND status <> 'cancelled' AND receipt_id <> ?
          AND receipt_id IN (SELECT id FROM receipts WHERE file_id IS NOT NULL)`
    )
    .all(uid, ya, receiptId) as { pool_code: string; item_code: string; amount_sen: number }[];
  for (const r of reliefRows) {
    u.relief[r.pool_code] = (u.relief[r.pool_code] ?? 0) + r.amount_sen;
    const k = `${r.pool_code}:${r.item_code}`;
    u.relief[k] = (u.relief[k] ?? 0) + r.amount_sen;
  }
  return u;
}

export function buildEngineInput(r: ReceiptRow, items: LineItemRow[]): EngineInput {
  const member = getMember(r.patient_member_id);
  if (!member || !r.receipt_date) throw new AppError(422, "receipt_incomplete", "the receipt needs a patient and a date");
  const companyV = getActiveVersion("company");
  const insuranceV = getActiveVersion("insurance");
  const company = (companyV?.config as CompanyPolicy | undefined) ?? null;
  const insurance = (insuranceV?.config as InsurancePolicy | undefined) ?? null;
  const user = db
    .prepare("SELECT employment_type, employment_start_date, est_annual_chargeable_income_sen FROM users WHERE id = ?")
    .get(currentUserId()) as UserRow;
  const ya = Number(r.receipt_date.slice(0, 4));
  const table = getReliefTable(ya);
  const rateTable = table ?? getReliefTable(2026);
  const locked = db
    .prepare("SELECT receipt_id, check_id, policy_version_id, channel, benefit_id, amount_sen, insured_share_sen, status, submitted_at, pool_key FROM claims WHERE receipt_id = ? AND status IN ('submitted','paid')")
    .all(r.id) as { receipt_id: number; check_id: number; policy_version_id: number; channel: "company" | "insurance"; benefit_id: string | null; amount_sen: number; insured_share_sen: number; status: "submitted" | "paid"; submitted_at: string | null; pool_key: string }[];
  const lockedReliefs = db
    .prepare("SELECT pool_code, item_code, amount_sen, status FROM tax_relief_records WHERE receipt_id = ? AND status IN ('kept','filed')")
    .all(r.id) as { pool_code: string; item_code: string; amount_sen: number; status: "kept" | "filed" }[];

  return {
    receipt: {
      id: r.id,
      documentType: (r.document_type as EngineInput["receipt"]["documentType"]) ?? null,
      date: r.receipt_date,
      dischargeDate: r.discharge_date,
      diagnosis: r.diagnosis,
      totalSen: r.total_sen,
      preApprovalConfirmed: r.pre_approval_confirmed === 1,
      lineItems: engineLineItems(items, r),
    },
    member: {
      id: member.id,
      name: member.name,
      aliases: JSON.parse(member.aliases),
      relationship: member.relationship,
      dob: member.dob,
      isStudying: member.is_studying === 1,
    },
    company: companyV && company ? { versionId: companyV.id, config: company } : null,
    insurance: insuranceV && insurance ? { versionId: insuranceV.id, config: insurance } : null,
    reliefTable: table,
    profile: {
      employmentType: user.employment_type,
      employmentStartDate: user.employment_start_date,
      marginalTaxRatePercent: rateTable ? marginalTaxRatePercent(rateTable, user.est_annual_chargeable_income_sen) : 0,
    },
    today: today(),
    usage: buildUsage(r.id, member.id, r.receipt_date, company, insurance),
    lockedClaims: locked.map<LockedClaim>((c) => ({
      channel: c.channel,
      benefitId: c.benefit_id,
      amountSen: c.amount_sen,
      insuredShareSen: c.insured_share_sen,
      status: c.status,
      submittedAt: c.submitted_at,
      poolKey: c.pool_key,
      allocations: c.channel === "insurance" ? insuranceAllocations(c) : companyAllocations(c),
    })),
    lockedReliefs: lockedReliefs.map<LockedRelief>((l) => ({ poolCode: l.pool_code, itemCode: l.item_code, amountSen: l.amount_sen, status: l.status })),
  };
}

/**
 * Run the engine for a receipt and save the result, claims and relief records in one
 * immediate transaction. Re-running on unchanged data keeps claim ids and amounts.
 */
export function checkReceipt(receiptId: number): CheckResult {
  const tx = db.transaction((): CheckResult => {
    const r = getReceiptRow(receiptId);
    if (!r) throw new AppError(404, "not_found", "receipt not found");
    if (r.status !== "ready" && r.status !== "checked") {
      const items = getLineItems(receiptId);
      const company = getActiveVersion("company")?.config as CompanyPolicy | undefined;
      throw new AppError(422, "receipt_incomplete", "review the receipt before checking it", reviewIssues(r, items, company ?? null));
    }
    const packed = db.prepare(`SELECT p.id FROM claim_packs p JOIN claim_pack_items i ON i.pack_id = p.id
      WHERE i.receipt_id = ? AND p.status IN ('submitted','paid')`).get(receiptId);
    if (packed) {
      const existing = currentCheck(r);
      if (existing) return existing;
      throw new AppError(409, "pack_locked", "this receipt belongs to a submitted claim pack");
    }
    const items = getLineItems(receiptId);
    const dateIssues = receiptDateIssues(r);
    if (dateIssues.length > 0) throw new AppError(422, "receipt_incomplete", "review the receipt dates before checking it", dateIssues);
    const input = buildEngineInput(r, items);
    const { result, claims, reliefs } = runCheck(input);
    result.estTaxSavedSen = taxSaving(Number(r.receipt_date!.slice(0, 4)), result.reliefSen, receiptId);
    result.channels.tax.estTaxSavedSen = result.estTaxSavedSen;

    // Financial invariant before anything is persisted: the three amounts sum to the
    // receipt's printed total, and planned + locked claims match the channel totals.
    if (result.insurancePaysSen + result.companyPaysSen + result.outOfPocketSen !== result.totalSen) {
      throw new AppError(500, "check_invariant", "insurance + company + out of pocket must equal the receipt total");
    }
    const lockedSum = (ch: "insurance" | "company") =>
      input.lockedClaims.filter((c) => c.channel === ch).reduce((s, c) => s + c.amountSen, 0);
    const plannedSum = (ch: "insurance" | "company") =>
      claims.filter((c) => c.channel === ch).reduce((s, c) => s + c.amountSen, 0) + lockedSum(ch);
    if (plannedSum("insurance") !== result.insurancePaysSen || plannedSum("company") !== result.companyPaysSen) {
      throw new AppError(500, "check_invariant", "planned and locked claims must match the channel totals");
    }
    if (result.reliefSen > result.outOfPocketSen || result.channels.tax.lockedReliefConflicts?.length) {
      if (input.lockedReliefs.length > 0) {
        throw new AppError(
          409,
          "locked_relief_conflict",
          "The recalculated reimbursements conflict with kept or filed tax relief. Cancel the affected relief records, then re-check the receipt.",
          { receiptId, reliefSen: result.reliefSen, outOfPocketSen: result.outOfPocketSen, conflicts: result.channels.tax.lockedReliefConflicts }
        );
      }
      throw new AppError(500, "check_invariant", "tax relief cannot exceed the out-of-pocket amount");
    }

    const version =
      (db.prepare("SELECT COALESCE(MAX(version), 0) AS v FROM check_results WHERE receipt_id = ?").get(receiptId) as { v: number }).v + 1;
    const full: CheckResult = { receiptId, checkVersion: version, checkedAt: new Date().toISOString(), ...result };
    const checkId = Number(
      db
        .prepare(
          `INSERT INTO check_results (receipt_id, version, company_policy_version_id, insurance_policy_version_id, relief_ya, result_json, out_of_pocket_sen)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(receiptId, version, result.policyVersions.company, result.policyVersions.insurance, result.reliefYa, JSON.stringify(full), result.outOfPocketSen)
        .lastInsertRowid
    );
    db.prepare("UPDATE receipts SET current_check_id = ?, status = 'checked', confirmed_at = COALESCE(confirmed_at, datetime('now')), updated_at = datetime('now') WHERE id = ?").run(
      checkId,
      receiptId
    );

    // Claims: update pending in place, insert new ones, cancel pending ones no longer produced.
    const pending = db
      .prepare("SELECT id, channel, benefit_id FROM claims WHERE receipt_id = ? AND status = 'pending'")
      .all(receiptId) as { id: number; channel: string; benefit_id: string | null }[];
    const kept = new Set<number>();
    for (const c of claims) {
      const existing = pending.find((p) => p.channel === c.channel && p.benefit_id === c.benefitId);
      if (existing) {
        kept.add(existing.id);
        db.prepare(
          `UPDATE claims SET amount_sen = ?, deadline = ?, check_id = ?, policy_version_id = ?, period_key = ?, pool_key = ?,
                  month_key = ?, insured_share_sen = ?, member_id = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(c.amountSen, c.deadline, checkId, c.policyVersionId, c.periodKey, c.poolKey, c.monthKey, c.insuredShareSen, input.member.id, existing.id);
      } else {
        db.prepare(
          `INSERT INTO claims (user_id, receipt_id, check_id, channel, benefit_id, policy_version_id, period_key, pool_key, member_id,
                               amount_sen, status, deadline, insured_share_sen, month_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
        ).run(currentUserId(), receiptId, checkId, c.channel, c.benefitId, c.policyVersionId, c.periodKey, c.poolKey, input.member.id, c.amountSen, c.deadline, c.insuredShareSen, c.monthKey);
      }
    }
    for (const p of pending) {
      if (!kept.has(p.id)) db.prepare("UPDATE claims SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(p.id);
    }

    // Relief records: same pattern with planned records.
    const planned = db
      .prepare("SELECT id, item_code FROM tax_relief_records WHERE receipt_id = ? AND status = 'planned'")
      .all(receiptId) as { id: number; item_code: string }[];
    const keptRelief = new Set<number>();
    for (const rr of reliefs) {
      const existing = planned.find((p) => p.item_code === rr.itemCode);
      if (existing) {
        keptRelief.add(existing.id);
        db.prepare("UPDATE tax_relief_records SET amount_sen = ?, pool_code = ?, ya = ?, check_id = ?, member_id = ?, updated_at = datetime('now') WHERE id = ?").run(
          rr.amountSen,
          rr.poolCode,
          rr.ya,
          checkId,
          input.member.id,
          existing.id
        );
      } else {
        db.prepare(
          `INSERT INTO tax_relief_records (user_id, receipt_id, check_id, ya, pool_code, item_code, member_id, amount_sen, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned')`
        ).run(currentUserId(), receiptId, checkId, rr.ya, rr.poolCode, rr.itemCode, input.member.id, rr.amountSen);
      }
    }
    for (const p of planned) {
      if (!keptRelief.has(p.id)) db.prepare("UPDATE tax_relief_records SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(p.id);
    }
    return full;
  });
  return tx.immediate();
}

export function currentCheck(r: ReceiptRow): CheckResult | null {
  if (!r.current_check_id) return null;
  const row = db.prepare("SELECT result_json FROM check_results WHERE id = ?").get(r.current_check_id) as { result_json: string } | undefined;
  if (!row) return null;
  const result = JSON.parse(row.result_json) as CheckResult;
  result.estTaxSavedSen = taxSaving(Number(r.receipt_date?.slice(0, 4)), result.reliefSen, r.id);
  result.channels.tax.estTaxSavedSen = result.estTaxSavedSen;
  return result;
}
