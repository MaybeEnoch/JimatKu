import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { matchMember } from "../domain/matchMember.js";
import { getReliefTable, marginalTaxRatePercent } from "../config/reliefs.js";
import type { CompanyPolicy, InsurancePolicy } from "../config/policyTypes.js";
import { companyPeriodKey, companyPoolKey, insurancePeriod, proratedLimit } from "../engine/index.js";
import { getActiveVersion } from "./policyStore.js";
import { activeMembers, insuranceMemberIds, memberView } from "./receipts.js";

type StatusSums = { pendingSen: number; submittedSen: number; paidSen: number };

function sumsByPool(channel: string, periodKey: string): Map<string, StatusSums> {
  const rows = db
    .prepare(
      `SELECT pool_key, status, SUM(amount_sen) AS s FROM claims
        WHERE user_id = ? AND channel = ? AND period_key = ? AND status IN ('pending','submitted','paid')
        GROUP BY pool_key, status`
    )
    .all(currentUserId(), channel, periodKey) as { pool_key: string; status: string; s: number }[];
  const out = new Map<string, StatusSums>();
  for (const r of rows) {
    if (!out.has(r.pool_key)) out.set(r.pool_key, { pendingSen: 0, submittedSen: 0, paidSen: 0 });
    const p = out.get(r.pool_key)!;
    const key = `${r.status}Sen` as keyof StatusSums;
    p[key] += r.s;
  }
  return out;
}

export interface CompanyBalanceRow {
  benefitId: string;
  name: string;
  scope: "family" | "per_person" | "employee";
  memberId: number | null;
  memberName: string | null;
  limitSen: number | null;
  pendingSen: number;
  submittedSen: number;
  paidSen: number;
  usedSen: number;
  remainingSen: number | null;
  periodEnd: string;
  deadline: string | null;
}

export function companyBalances(): CompanyBalanceRow[] {
  const company = getActiveVersion("company")?.config as CompanyPolicy | undefined;
  if (!company) return [];
  const startDate = (db.prepare("SELECT employment_start_date FROM users WHERE id = ?").get(currentUserId()) as { employment_start_date: string | null }).employment_start_date;
  const sums = sumsByPool("company", companyPeriodKey(company));
  const members = activeMembers();
  const rows: CompanyBalanceRow[] = [];
  for (const b of company.benefits.filter((x) => x.enabled)) {
    const limit = proratedLimit(b.annualLimitSen, company, startDate);
    const base = { benefitId: b.id, name: b.name, scope: b.limitScope, periodEnd: company.benefitYear.end, deadline: company.claimRules.yearEndCutoff };
    const row = (memberId: number | null, memberName: string | null, pool: string): CompanyBalanceRow => {
      const s = sums.get(pool) ?? { pendingSen: 0, submittedSen: 0, paidSen: 0 };
      const used = s.pendingSen + s.submittedSen + s.paidSen;
      return { ...base, memberId, memberName, limitSen: limit, pendingSen: s.pendingSen, submittedSen: s.submittedSen, paidSen: s.paidSen, usedSen: used, remainingSen: limit == null ? null : Math.max(0, limit - used) };
    };
    if (b.limitScope === "per_person") {
      const covered = members.filter((m) => b.coveredRelationships.includes(m.relationship));
      const usedRows = covered.map((m) => row(m.id, m.name, companyPoolKey(b, m.id))).filter((r) => r.usedSen > 0);
      rows.push(...usedRows);
      rows.push({
        ...base,
        memberId: null,
        memberName: "per person",
        limitSen: limit,
        pendingSen: usedRows.reduce((s, r) => s + r.pendingSen, 0),
        submittedSen: usedRows.reduce((s, r) => s + r.submittedSen, 0),
        paidSen: usedRows.reduce((s, r) => s + r.paidSen, 0),
        usedSen: usedRows.reduce((s, r) => s + r.usedSen, 0),
        remainingSen: null,
      });
    } else {
      rows.push(row(null, null, companyPoolKey(b, 0)));
    }
  }
  return rows;
}

export function insuranceBalances() {
  const policy = getActiveVersion("insurance")?.config as InsurancePolicy | undefined;
  if (!policy) return null;
  const period = insurancePeriod(policy, today());
  const members = activeMembers();
  const persons = policy.insuredPersons.map((p) => {
    const m = members.find((x) => matchMember(p.name, [{ ...memberView(x) }]));
    const ids = insuranceMemberIds(policy, p);
    const claims = ids.length
      ? (db
          .prepare(
            `SELECT pool_key, benefit_id, amount_sen, insured_share_sen FROM claims
              WHERE user_id = ? AND channel = 'insurance' AND period_key = ? AND member_id IN (${ids.map(() => '?').join(',')}) AND status IN ('pending','submitted','paid')`
          )
          .all(currentUserId(), period.key, ...ids) as { pool_key: string; benefit_id: string; amount_sen: number; insured_share_sen: number }[])
      : [];
    const used = claims.reduce((s, c) => s + c.amount_sen, 0);
    const coIns = claims.filter((c) => c.benefit_id === "hospitalisation").reduce((s, c) => s + c.insured_share_sen, 0);
    return {
      name: p.name,
      memberId: m?.id ?? null,
      relationship: p.relationship,
      annualLimitSen: policy.overallAnnualLimitSen,
      usedSen: used,
      remainingSen: policy.overallAnnualLimitSen == null ? null : Math.max(0, policy.overallAnnualLimitSen - used),
      limitGroups: policy.limitGroups.map((g) => {
        const gUsed = claims.filter((c) => c.pool_key.replace(/:member:\d+$/, '') === `insurance:${g.id}`).reduce((s, c) => s + c.amount_sen, 0);
        return { id: g.id, name: g.name, limitSen: g.annualLimitSen, usedSen: gUsed, remainingSen: Math.max(0, g.annualLimitSen - gUsed) };
      }),
      coInsurance: policy.coInsurance ? { usedSen: coIns, capSen: policy.coInsurance.capPerYearSen } : null,
    };
  });
  return { planName: policy.planName, policyYearStart: period.start, policyYearEnd: period.end, persons };
}

/**
 * Relief per pool and item. usedSen counts confirmed relief only (entries with a receipt
 * file), so limits and tax saved never rely on a receipt the user may not have.
 * possibleSen is relief from hand-added entries still waiting for their receipt.
 */
export function taxBalances(ya: number) {
  const table = getReliefTable(ya);
  if (!table) return null;
  const rows = db
    .prepare(
      `SELECT t.pool_code, t.item_code,
              SUM(CASE WHEN r.file_id IS NOT NULL THEN t.amount_sen ELSE 0 END) AS confirmed,
              SUM(CASE WHEN r.file_id IS NULL THEN t.amount_sen ELSE 0 END) AS possible
         FROM tax_relief_records t JOIN receipts r ON r.id = t.receipt_id
        WHERE t.user_id = ? AND t.ya = ? AND t.status <> 'cancelled'
        GROUP BY t.pool_code, t.item_code`
    )
    .all(currentUserId(), ya) as { pool_code: string; item_code: string; confirmed: number; possible: number }[];
  const sum = (key: "confirmed" | "possible", pool: string, item?: string) =>
    rows.filter((r) => r.pool_code === pool && (!item || r.item_code === item)).reduce((s, r) => s + r[key], 0);
  const pools = table.pools.map((p) => {
    const u = sum("confirmed", p.code);
    return {
      poolCode: p.code,
      name: p.name,
      limitSen: p.limitSen,
      usedSen: u,
      possibleSen: sum("possible", p.code),
      remainingSen: Math.max(0, p.limitSen - u),
      items: p.items.map((i) => {
        const iu = sum("confirmed", p.code, i.code);
        return {
          itemCode: i.code,
          name: i.name,
          subLimitSen: i.subLimitSen,
          usedSen: iu,
          possibleSen: sum("possible", p.code, i.code),
          remainingSen: i.subLimitSen == null ? null : Math.max(0, i.subLimitSen - iu),
        };
      }),
    };
  });
  const income = (db.prepare("SELECT est_annual_chargeable_income_sen AS i FROM users WHERE id = ?").get(currentUserId()) as { i: number }).i;
  const rate = marginalTaxRatePercent(table, income);
  const total = pools.reduce((s, p) => s + p.usedSen, 0);
  return {
    ya,
    pools,
    reliefSen: total,
    possibleReliefSen: pools.reduce((s, p) => s + p.possibleSen, 0),
    estTaxSavedSen: Math.floor((total * rate) / 100),
    marginalTaxRatePercent: rate,
    expenseDeadline: String(table.filing.expenseDeadline ?? ""),
    disclaimer: table.disclaimer,
  };
}
