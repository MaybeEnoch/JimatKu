import type { ExclusionRule, InsuranceBenefitItem, InsurancePolicy, LineItemFlags, SourceCitation } from "../config/policyTypes.js";
import { addDays, diffDays } from "../lib/dates.js";
import { formatRM, percentOf } from "../lib/money.js";
import { matchMember } from "../domain/matchMember.js";
import { allocate, type Ledger } from "./allocate.js";
import {
  MEDICAL_EXPENSE_TYPES,
  type ChannelOutcome,
  type EngineInput,
  type EngineLineItem,
  type PerBenefit,
  type PlannedClaim,
} from "./types.js";

/** The policy year that contains `date`, shifted by whole years from the configured one. */
export function insurancePeriod(policy: InsurancePolicy, date: string): { start: string; end: string; key: string } {
  const shift = (d: string, years: number) => {
    const [y, m, day] = d.split("-").map(Number);
    // keep 29 Feb safe by clamping to the 28th in non-leap years
    const target = new Date(Date.UTC(y + years, m - 1, day));
    if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
    return target.toISOString().slice(0, 10);
  };
  let k = Number(date.slice(0, 4)) - Number(policy.policyYear.start.slice(0, 4));
  let start = shift(policy.policyYear.start, k);
  if (start > date) {
    k -= 1;
    start = shift(policy.policyYear.start, k);
  }
  const end = shift(policy.policyYear.end, k);
  return { start, end, key: `insurance:${start}..${end}` };
}

/** All flags in `required` are true on the item. */
export const flagsSatisfied = (required: Partial<LineItemFlags> | undefined, flags: LineItemFlags) =>
  !required || Object.entries(required).every(([k, v]) => !v || flags[k as keyof LineItemFlags] === true);

/** Does an exclusion rule hit this item (by type or by flag), and is it not lifted by exceptWhen? */
export function exclusionHits(rule: ExclusionRule, item: EngineLineItem): boolean {
  const byType = rule.expenseTypes?.includes(item.expenseType) ?? false;
  const byFlag =
    !!rule.flags &&
    Object.keys(rule.flags).length > 0 &&
    Object.entries(rule.flags).every(([k, v]) => v && item.flags[k as keyof LineItemFlags] === true);
  if (!byType && !byFlag) return false;
  if (rule.exceptWhen && Object.keys(rule.exceptWhen).length > 0 && flagsSatisfied(rule.exceptWhen, item.flags)) return false;
  return true;
}

const HOSPITAL_CLAIM = "hospitalisation";

interface ClaimGroup {
  key: string; // claim benefit id
  name: string;
  poolKey: string;
  items: { item: EngineLineItem; benefit: InsuranceBenefitItem; eligible: number }[];
  copay: number;
  coInsurance: number;
}

export function runInsurance(
  input: EngineInput,
  ledger: Ledger
): { outcome: ChannelOutcome; claims: PlannedClaim[] } {
  const none = (status: ChannelOutcome["status"], reason: string, extra: Partial<ChannelOutcome> = {}) => ({
    outcome: { status, amountSen: 0, reason, citations: [], ...extra },
    claims: [] as PlannedClaim[],
  });
  const { receipt, member, today } = input;
  const medical = receipt.lineItems.filter((it) => MEDICAL_EXPENSE_TYPES.has(it.expenseType));
  if (medical.length === 0) return none("not_applicable", "Not a medical expense");
  if (!input.insurance) return none("not_applicable", "No insurance policy is set up");
  const policy = input.insurance.config;

  // Locked: the claim was already submitted or paid; keep its amount, do not recompute.
  // Its amount was reserved up front in runCheck; booking it here hands the reservation
  // back so the per-item ledger and the payer budget stay in sync.
  const locked = input.lockedClaims.filter((c) => c.channel === "insurance");
  if (locked.length > 0) {
    const total = locked.reduce((s, c) => s + c.amountSen, 0);
    const ids = medical.map((it) => it.id);
    ledger.release(total);
    ledger.pay("insurance", ids, total);
    const c = locked[0];
    return none("locked", `${c.status === "paid" ? "Paid" : "Submitted"}${c.submittedAt ? ` on ${c.submittedAt.slice(0, 10)}` : ""}, ${formatRM(total)}`, {
      amountSen: total,
    });
  }

  const insured = policy.insuredPersons.find((p) => matchMember(p.name, [{ id: member.id, name: member.name, aliases: member.aliases }]));
  if (!insured) return none("not_covered", `${member.name} is not an insured person on ${policy.planName}`);
  if (receipt.date < insured.coverStart) {
    return none("not_covered", `${member.name}'s cover starts on ${insured.coverStart}`);
  }
  const period = insurancePeriod(policy, receipt.date);

  // Waiting period
  const diagnosis = (receipt.diagnosis ?? "").toLowerCase();
  const specified = policy.waitingPeriods.find((w) => w.kind === "specified_illness");
  const specifiedHit =
    !!specified &&
    !!diagnosis &&
    (specified.conditions ?? []).some((cond) =>
      cond
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length >= 5 && !["requiring", "surgery", "disease", "chronic"].includes(w))
        .some((w) => diagnosis.includes(w))
    );
  const kind = medical.some((it) => it.flags.accidentRelated === true) ? "accident" : specifiedHit ? "specified_illness" : "illness";
  const waiting = policy.waitingPeriods.find((w) => w.kind === kind);
  if (waiting && diffDays(receipt.date, insured.coverStart) < waiting.days) {
    return none("waiting_period", `Within the ${waiting.days}-day waiting period for ${kind.replace("_", " ")} (cover started ${insured.coverStart})`);
  }

  const citations: SourceCitation[] = [];
  const cite = (src?: SourceCitation[]) => src?.forEach((c) => citations.push(c));
  let notCoveredSen = 0;
  let excessSen = 0;
  const reasons: string[] = [];

  // Exclusions and benefit mapping per item
  const isHospitalBill = receipt.documentType === "hospital_bill";
  const anySpecialist = medical.some((it) => it.expenseType === "specialist_consultation");
  const mapped: { item: EngineLineItem; benefit: InsuranceBenefitItem }[] = [];
  for (const item of medical) {
    const amount = ledger.left(item.id);
    if (amount <= 0) continue;
    const excl = policy.exclusions.find((r) => exclusionHits(r, item));
    if (excl) {
      notCoveredSen += amount;
      ledger.note(item.id, `Insurance: ${excl.text}`);
      if (!reasons.includes(excl.text)) reasons.push(excl.text);
      cite(excl.source);
      continue;
    }
    const candidates = policy.benefits.filter(
      (b) => b.enabled && b.expenseTypes.includes(item.expenseType) && flagsSatisfied(b.requires, item.flags)
    );
    let chosen: InsuranceBenefitItem | undefined;
    if (isHospitalBill) {
      const hosp = candidates.filter((b) => b.group === "hospitalisation");
      chosen = hosp.find((b) => !b.timeWindow) ?? hosp[0] ?? candidates[0];
    } else {
      const outpatient = candidates.filter((b) => b.group !== "hospitalisation");
      const specific = outpatient.find((b) => b.requires && Object.keys(b.requires).length > 0);
      const rider = outpatient.filter((b) => b.group === "outpatient_rider");
      const preferred = rider.find((b) => b.id === (anySpecialist ? "opd_specialist" : "opd_gp"));
      chosen = specific ?? preferred ?? rider[0] ?? outpatient[0];
    }
    if (!chosen) {
      notCoveredSen += amount;
      ledger.note(item.id, "Insurance: not covered by your plan");
      if (!reasons.includes("Not covered by your plan")) reasons.push("Not covered by your plan");
      continue;
    }
    mapped.push({ item, benefit: chosen });
  }

  if (mapped.length === 0) {
    return none("not_covered", reasons[0] ?? "Not covered by your plan", { citations, breakdown: { eligibleSen: 0, notCoveredSen, excessSen: 0, copaySen: 0, coInsuranceSen: 0 } });
  }

  // Group items into claims: one hospitalisation claim, otherwise one per benefit.
  const groups = new Map<string, ClaimGroup>();
  const poolFor = (b: InsuranceBenefitItem) =>
    b.group === "hospitalisation"
      ? `insurance:${HOSPITAL_CLAIM}:member:${member.id}`
      : `insurance:${b.limitGroupId ?? b.id}:member:${member.id}`;
  for (const { item, benefit } of mapped) {
    const key = benefit.group === "hospitalisation" ? HOSPITAL_CLAIM : benefit.id;
    const name = benefit.group === "hospitalisation" ? "Hospitalisation" : benefit.name;
    if (!groups.has(key)) groups.set(key, { key, name, poolKey: poolFor(benefit), items: [], copay: 0, coInsurance: 0 });
    groups.get(key)!.items.push({ item, benefit, eligible: ledger.left(item.id) });
    cite(benefit.source);
  }

  // Limits per benefit
  const poolUsedNow = new Map<string, number>();
  const used = (pool: string) => (input.usage.insurance[pool] ?? 0) + (poolUsedNow.get(pool) ?? 0);
  const take = (pool: string, n: number) => poolUsedNow.set(pool, (poolUsedNow.get(pool) ?? 0) + n);
  let overallLeft =
    policy.overallAnnualLimitSen == null ? Number.MAX_SAFE_INTEGER : Math.max(0, policy.overallAnnualLimitSen - input.usage.insuranceOverallUsed);
  let poolEmpty = false;

  for (const g of groups.values()) {
    const byBenefit = new Map<string, typeof g.items>();
    for (const row of g.items) {
      if (!byBenefit.has(row.benefit.id)) byBenefit.set(row.benefit.id, []);
      byBenefit.get(row.benefit.id)!.push(row);
    }
    for (const rows of byBenefit.values()) {
      const b = rows[0].benefit;
      const sum = rows.reduce((s, r) => s + r.eligible, 0);
      let cap = sum;
      if (b.limitType === "per_day" && b.limitSen != null) {
        let days = Math.max(1, receipt.dischargeDate ? diffDays(receipt.dischargeDate, receipt.date) : 1);
        if (b.maxDaysPerYear != null) days = Math.min(days, b.maxDaysPerYear);
        cap = Math.min(cap, b.limitSen * days);
      } else if (b.limitType === "per_visit" && b.limitSen != null) {
        cap = Math.min(cap, b.limitSen);
      }
      excessSen += sum - cap;
      const yearly = b.limitType === "per_year" ? b.limitSen : b.annualLimitSen ?? null;
      if (yearly != null) {
        const pool = `insurance:${b.id}:member:${member.id}`;
        const room = Math.max(0, yearly - used(pool));
        if (room < cap) poolEmpty = true;
        cap = Math.min(cap, room);
        take(pool, cap);
      }
      if (b.limitGroupId) {
        const grp = policy.limitGroups.find((x) => x.id === b.limitGroupId);
        if (grp) {
          const pool = `insurance:${grp.id}:member:${member.id}`;
          const room = Math.max(0, grp.annualLimitSen - used(pool));
          if (room < cap) poolEmpty = true;
          cap = Math.min(cap, room);
          take(pool, cap);
        }
      }
      if (overallLeft < cap) poolEmpty = true;
      cap = Math.min(cap, overallLeft);
      overallLeft -= cap;
      const parts = allocate(cap, rows.map((r) => r.eligible));
      rows.forEach((r, i) => {
        if (parts[i] < r.eligible) ledger.note(r.item.id, `Insurance: capped by the ${b.name} limit`);
        r.eligible = parts[i];
      });
      if (b.limitType === "per_day" && sum > cap) {
        reasons.push(`${b.name} capped at ${formatRM(b.limitSen ?? 0)} per day (${formatRM(sum - cap)} excess)`);
      }
    }
  }

  // Co-payment and co-insurance (the insured person's share)
  let copaySen = 0;
  let coInsuranceSen = 0;
  let coInsLeft =
    policy.coInsurance?.capPerYearSen == null ? Number.MAX_SAFE_INTEGER : Math.max(0, policy.coInsurance.capPerYearSen - input.usage.coInsuranceUsed);
  for (const g of groups.values()) {
    for (const b of new Set(g.items.map((r) => r.benefit))) {
      if (!b.copay) continue;
      const rows = g.items.filter((r) => r.benefit === b);
      const eligible = rows.reduce((s, r) => s + r.eligible, 0);
      const panel = rows.every((r) => r.item.flags.panelProvider === true);
      const share = percentOf(eligible, panel ? b.copay.panelPercent : b.copay.nonPanelPercent);
      g.copay += share;
      copaySen += share;
    }
    if (policy.coInsurance) {
      const eligible = g.items.filter((r) => r.benefit.coInsuranceApplies).reduce((s, r) => s + r.eligible, 0);
      const share = Math.min(percentOf(eligible, policy.coInsurance.percent), coInsLeft);
      coInsLeft -= share;
      g.coInsurance = share;
      coInsuranceSen += share;
    }
  }

  const eligibleSen = [...groups.values()].reduce((s, g) => s + g.items.reduce((t, r) => t + r.eligible, 0), 0);
  const deadline = addDays(receipt.dischargeDate ?? receipt.date, policy.claimRules.submissionWindowDays);
  const daysLeft = diffDays(deadline, today);
  const breakdown = { eligibleSen, notCoveredSen, excessSen, copaySen, coInsuranceSen };

  const perBenefit: PerBenefit[] = [];
  const claims: PlannedClaim[] = [];
  let amountSen = 0;
  const passed = deadline < today;
  for (const g of groups.values()) {
    const eligible = g.items.reduce((s, r) => s + r.eligible, 0);
    const pays = Math.max(0, eligible - g.copay - g.coInsurance);
    if (pays <= 0) continue;
    let booked = pays;
    if (!passed) {
      // insurer's payout spread over the items in proportion to what was eligible on each;
      // `booked` is what actually fit the receipt's remaining payer room
      booked = ledger.pay("insurance", g.items.map((r) => r.item.id), pays, g.items.map((r) => r.eligible)).reduce((s, n) => s + n, 0);
      claims.push({
        channel: "insurance",
        benefitId: g.key,
        amountSen: booked,
        poolKey: g.poolKey,
        periodKey: period.key,
        monthKey: null,
        deadline,
        insuredShareSen: g.copay + g.coInsurance,
        policyVersionId: input.insurance.versionId,
      });
    }
    amountSen += booked;
    perBenefit.push({ benefitId: g.key, benefitName: g.name, amountSen: booked, limitSen: null, remainingAfterSen: null, poolKey: g.poolKey });
  }

  if (amountSen === 0) {
    const status = poolEmpty ? "limit_reached" : "not_covered";
    return none(status, poolEmpty ? "The plan limit for this benefit is used up" : reasons[0] ?? "Not covered by your plan", {
      citations,
      breakdown,
      deadline,
    });
  }

  const parts: string[] = [];
  if (excessSen > 0) parts.push(`${formatRM(excessSen)} above the plan limits`);
  if (copaySen > 0) parts.push(`${formatRM(copaySen)} co-payment`);
  if (coInsuranceSen > 0) parts.push(`${formatRM(coInsuranceSen)} co-insurance`);
  if (notCoveredSen > 0) parts.push(`${formatRM(notCoveredSen)} not covered`);
  const first = perBenefit[0];
  const reason = `${perBenefit.map((p) => p.benefitName).join(", ")}: eligible ${formatRM(eligibleSen)}${parts.length ? `; you bear ${parts.join(", ")}` : ""}`;

  return {
    outcome: {
      status: passed ? "deadline_passed" : "claimable",
      amountSen,
      reason: passed ? `The ${policy.claimRules.submissionWindowDays}-day claim window ended on ${deadline}` : reason,
      deadline,
      daysLeft,
      benefitId: first.benefitId,
      benefitName: first.benefitName,
      perBenefit,
      breakdown,
      citations,
    },
    claims,
  };
}
