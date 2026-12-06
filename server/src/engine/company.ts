import type { CompanyBenefit, CompanyPolicy, SourceCitation } from "../config/policyTypes.js";
import { addDays, ageOn, diffDays, minDate } from "../lib/dates.js";
import { formatRM } from "../lib/money.js";
import { EXPENSE_TYPE_INFO } from "../config/policyCatalog.js";
import type { Ledger } from "./allocate.js";
import { exclusionHits } from "./insurance.js";
import type { ChannelOutcome, EngineInput, EngineLineItem, PerBenefit, PlannedClaim } from "./types.js";

export const companyPeriodKey = (p: CompanyPolicy) => `company:${p.benefitYear.start}..${p.benefitYear.end}`;

export function companyPoolKey(b: CompanyBenefit, memberId: number): string {
  if (b.limitScope === "family") return `company:${b.id}:family`;
  if (b.limitScope === "per_person") return `company:${b.id}:member:${memberId}`;
  return `company:${b.id}:employee`;
}

/** Annual limit after pro-ration for someone who joined during the benefit year (rounded down to RM1). */
export function proratedLimit(limitSen: number | null, policy: CompanyPolicy, employmentStart: string | null): number | null {
  if (limitSen == null || policy.eligibility.proration !== "full_months_remaining_div_12" || !employmentStart) return limitSen;
  const { start, end } = policy.benefitYear;
  if (employmentStart > end) return 0;
  if (employmentStart <= start) return limitSen;
  const [sy, sm, sd] = employmentStart.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  // full months: the start month counts only when employment starts on its 1st
  const months = (ey - sy) * 12 + (em - sm) + (sd === 1 ? 1 : 0);
  return Math.floor((limitSen * Math.max(0, months)) / 12 / 100) * 100;
}

const label = (t: string) => EXPENSE_TYPE_INFO[t as keyof typeof EXPENSE_TYPE_INFO]?.label ?? t;

type Miss = { kind: "limit" | "frequency" | "preapproval" | "person" | "excluded" | "disabled" | "eligibility"; reason: string };
const MISS_ORDER: Miss["kind"][] = ["limit", "frequency", "preapproval", "person", "eligibility", "excluded", "disabled"];

export function runCompany(input: EngineInput, ledger: Ledger): { outcome: ChannelOutcome; claims: PlannedClaim[] } {
  const none = (status: ChannelOutcome["status"], reason: string, extra: Partial<ChannelOutcome> = {}) => ({
    outcome: { status, amountSen: 0, reason, citations: [], ...extra },
    claims: [] as PlannedClaim[],
  });
  if (!input.company) return none("not_applicable", "No company handbook is set up");
  const policy = input.company.config;
  const { receipt, member, today, usage, profile } = input;
  const rel = member.relationship;

  const outOfPeriod = receipt.date < policy.benefitYear.start || receipt.date > policy.benefitYear.end;
  const beforeEmployment = profile.employmentStartDate != null && receipt.date < profile.employmentStartDate;
  const periodKey = companyPeriodKey(policy);
  const monthKey = receipt.date.slice(0, 7);
  const deadline = minDate(addDays(receipt.date, policy.claimRules.submissionWindowDays), policy.claimRules.yearEndCutoff ?? "9999-12-31");
  const daysLeft = diffDays(deadline, today);
  const passed = deadline < today;

  const rule = policy.eligibility.rules.find((r) => r.employmentType === profile.employmentType);
  const eligibleIds = rule ? rule.eligibleBenefitIds : [];
  const isEligible = (b: CompanyBenefit) => eligibleIds === "all" || eligibleIds.includes(b.id);

  const citations: SourceCitation[] = [];
  const cite = (src?: SourceCitation[]) => src?.forEach((c) => citations.push(c));

  // Amounts assigned on this receipt so far, per pool and per month pool.
  const nowUsed = new Map<string, number>();
  const add = (k: string, n: number) => nowUsed.set(k, (nowUsed.get(k) ?? 0) + n);
  const limitOf = (b: CompanyBenefit) => proratedLimit(b.annualLimitSen, policy, profile.employmentStartDate);
  const annualRoom = (b: CompanyBenefit) => {
    const limit = limitOf(b);
    if (limit == null) return Number.MAX_SAFE_INTEGER;
    const pool = companyPoolKey(b, member.id);
    return Math.max(0, limit - (usage.company[pool] ?? 0) - (nowUsed.get(pool) ?? 0));
  };
  const monthRoom = (b: CompanyBenefit) => {
    if (b.perMonthLimitSen == null) return Number.MAX_SAFE_INTEGER;
    const key = `${companyPoolKey(b, member.id)}|${monthKey}`;
    return Math.max(0, b.perMonthLimitSen - (usage.companyMonth[key] ?? 0) - (nowUsed.get(key) ?? 0));
  };
  const room = (b: CompanyBenefit) => Math.min(annualRoom(b), monthRoom(b));

  const perBenefit: PerBenefit[] = [];
  const claims: PlannedClaim[] = [];
  const lockedIds = new Set<string>();

  // Locked claims keep their amount and are not recomputed. Their amounts were reserved
  // up front in runCheck; booking them here hands the reservations back so the per-item
  // ledger and the payer budget stay in sync.
  const lockedTotal = input.lockedClaims
    .filter((x) => x.channel === "company")
    .reduce((s, x) => s + x.amountSen, 0);
  for (const c of input.lockedClaims.filter((x) => x.channel === "company")) {
    ledger.release(c.amountSen, c.allocations);
    const b = policy.benefits.find((x) => x.id === c.benefitId);
    const covered = receipt.lineItems.filter((it) => ledger.left(it.id) > 0 && (!b || b.coveredExpenseTypes.includes(it.expenseType)));
    const ids = (covered.length ? covered : receipt.lineItems.filter((it) => ledger.left(it.id) > 0)).map((it) => it.id);
    if (c.allocations) {
      for (const a of c.allocations) {
        ledger.pay("company", [a.lineItemId], a.amountSen);
        ledger.companyBenefitIds.set(a.lineItemId, a.benefitId);
      }
    } else {
      ledger.pay("company", ids, c.amountSen);
      for (const id of ids) ledger.companyBenefitIds.set(id, c.benefitId ?? "unknown");
    }
    if (b) {
      lockedIds.add(b.id);
      add(companyPoolKey(b, member.id), c.amountSen);
      add(`${companyPoolKey(b, member.id)}|${monthKey}`, c.amountSen);
    }
    perBenefit.push({
      benefitId: c.benefitId ?? "unknown",
      benefitName: b?.name ?? c.benefitId ?? "Benefit",
      amountSen: c.amountSen,
      limitSen: !outOfPeriod && b ? limitOf(b) : null,
      remainingAfterSen: !outOfPeriod && b && limitOf(b) != null ? annualRoom(b) : null,
      poolKey: c.poolKey,
      locked: true,
    });
  }

  // A newer handbook cannot remove commitments already made under an older year.
  // Only new claims are subject to the active benefit period and employment dates.
  if (outOfPeriod || beforeEmployment) {
    if (lockedTotal > 0) {
      return none("locked", `Submitted or paid company claims: ${formatRM(lockedTotal)}`, { amountSen: lockedTotal, perBenefit });
    }
    if (beforeEmployment) return none("not_covered", `This expense predates your employment start date (${profile.employmentStartDate})`);
    return none(
      "out_of_period",
      `This receipt is from ${receipt.date.slice(0, 4)}; JimatKu only has the ${policy.benefitYear.start}..${policy.benefitYear.end} benefit year`
    );
  }

  function check(b: CompanyBenefit, item: EngineLineItem): Miss | null {
    const lists = b.coveredExpenseTypes.includes(item.expenseType) || b.excludedExpenseTypes.includes(item.expenseType);
    if (!b.enabled) return lists ? { kind: "disabled", reason: b.conditions[0] ?? `${b.name} is not offered` } : null;
    if (b.excludedExpenseTypes.includes(item.expenseType)) return { kind: "excluded", reason: `${b.name} excludes ${label(item.expenseType)}` };
    if (!b.coveredExpenseTypes.includes(item.expenseType)) return null;
    if (lockedIds.has(b.id)) return { kind: "limit", reason: `${b.name} was already claimed for this receipt` };
    if (!isEligible(b)) return { kind: "eligibility", reason: `${b.name} is not available for your employment type` };
    if (!b.coveredRelationships.includes(rel)) return { kind: "person", reason: `${b.name} does not cover your ${rel}` };
    if (rel === "spouse" && !policy.dependants.spouseCovered) return { kind: "person", reason: "Spouses are not covered" };
    if ((rel === "parent" || rel === "grandparent") && !policy.dependants.parentsCoveredOnlyBy.includes(b.id)) {
      return { kind: "person", reason: `Parents are only covered under ${policy.dependants.parentsCoveredOnlyBy.join(", ") || "no benefit"}` };
    }
    if (rel === "child") {
      const max = b.childMaxAge ?? (member.isStudying ? policy.dependants.childMaxAgeStudying : policy.dependants.childMaxAge);
      const on = b.category === "childcare" ? policy.benefitYear.start : receipt.date;
      if (ageOn(member.dob, on) > max) return { kind: "person", reason: `${b.name} covers children up to age ${max}` };
    }
    if (b.effectiveFrom && receipt.date < b.effectiveFrom) return { kind: "person", reason: `${b.name} starts on ${b.effectiveFrom}` };
    const relFrom = b.relationshipEffectiveFrom?.[rel];
    if (relFrom && receipt.date < relFrom) return { kind: "person", reason: `${b.name} covers your ${rel} from ${relFrom}` };
    if (b.maxPersons != null) {
      const users = usage.companyMembers[b.id] ?? [];
      if (!users.includes(member.id) && users.length >= b.maxPersons) {
        return { kind: "limit", reason: `${b.name} is already used for ${b.maxPersons} people` };
      }
    }
    for (const [i, f] of (b.frequency ?? []).entries()) {
      if (!f.expenseTypes.includes(item.expenseType)) continue;
      if (f.relationships && !f.relationships.includes(rel)) continue;
      if ((usage.frequency[`${b.id}#${i}`] ?? 0) >= f.maxCount) {
        return { kind: "frequency", reason: `${b.name}: ${label(item.expenseType)} allowed ${f.maxCount} time(s) every ${f.periodYears} year(s)` };
      }
    }
    if (b.requiresPreApproval && !receipt.preApprovalConfirmed) {
      return { kind: "preapproval", reason: `${b.name} needs written pre-approval; confirm it on the receipt` };
    }
    if (room(b) <= 0) return { kind: "limit", reason: `${b.name} limit is used up` };
    return null;
  }

  // Assign each item to the first benefit that covers it and still has room.
  const assigned = new Map<string, EngineLineItem[]>();
  const misses: Miss[] = [];
  let excludedSen = 0;
  for (const item of receipt.lineItems) {
    const left = ledger.left(item.id);
    if (left <= 0) continue;
    const gx = policy.generalExclusions.find((r) => exclusionHits(r, item));
    if (gx) {
      excludedSen += left;
      misses.push({ kind: "excluded", reason: gx.text });
      ledger.note(item.id, `Company: ${gx.text}`);
      cite(gx.source);
      continue;
    }
    let chosen: CompanyBenefit | null = null;
    const itemMisses: Miss[] = [];
    for (const b of policy.benefits) {
      const lists = b.coveredExpenseTypes.includes(item.expenseType) || b.excludedExpenseTypes.includes(item.expenseType);
      if (!lists) continue;
      const miss = check(b, item);
      if (miss) {
        itemMisses.push(miss);
        continue;
      }
      chosen = b;
      break;
    }
    if (!chosen) {
      const best =
        itemMisses.sort((a, b) => MISS_ORDER.indexOf(a.kind) - MISS_ORDER.indexOf(b.kind))[0] ??
        ({ kind: "excluded", reason: `No handbook benefit covers ${label(item.expenseType)}` } as Miss);
      misses.push(best);
      ledger.note(item.id, `Company: ${best.reason}`);
      continue;
    }
    if (!assigned.has(chosen.id)) assigned.set(chosen.id, []);
    assigned.get(chosen.id)!.push(item);
    add(companyPoolKey(chosen, member.id), left); // provisional, so the next item sees the room left
    add(`${companyPoolKey(chosen, member.id)}|${monthKey}`, left);
  }
  // Undo the provisional amounts; the caps below book the real ones.
  for (const [id, items] of assigned) {
    const b = policy.benefits.find((x) => x.id === id)!;
    const sum = items.reduce((s, it) => s + ledger.left(it.id), 0);
    add(companyPoolKey(b, member.id), -sum);
    add(`${companyPoolKey(b, member.id)}|${monthKey}`, -sum);
  }

  let amountSen = 0;
  let limited = false;
  for (const [id, items] of assigned) {
    const b = policy.benefits.find((x) => x.id === id)!;
    cite(b.source);
    const sum = items.reduce((s, it) => s + ledger.left(it.id), 0);
    let cap = sum;
    if (b.perVisitLimitSen != null) cap = Math.min(cap, b.perVisitLimitSen);
    if (b.nonPanelPerVisitLimitSen != null && !items.every((it) => it.flags.panelProvider === true)) {
      cap = Math.min(cap, b.nonPanelPerVisitLimitSen);
    }
    if (b.perEventLimitSen != null) cap = Math.min(cap, b.perEventLimitSen);
    const r = room(b);
    if (r < cap) limited = true;
    cap = Math.min(cap, r);
    const pool = companyPoolKey(b, member.id);
    add(pool, cap);
    add(`${pool}|${monthKey}`, cap);
    if (cap <= 0) continue;
    if (!passed) {
      const parts = ledger.pay("company", items.map((it) => it.id), cap);
      cap = parts.reduce((s, n) => s + n, 0);
      items.forEach((it, i) => {
        if (parts[i] > 0) ledger.companyBenefitIds.set(it.id, b.id);
      });
    }
    if (cap < sum) items.forEach((it) => ledger.note(it.id, `Company: ${b.name} pays up to its limit`));
    amountSen += cap;
    const limit = limitOf(b);
    perBenefit.push({
      benefitId: b.id,
      benefitName: b.name,
      amountSen: cap,
      limitSen: limit,
      remainingAfterSen: limit == null ? null : annualRoom(b),
      poolKey: pool,
      ...(b.perMonthLimitSen != null ? { monthKey } : {}),
    });
    if (!passed) {
      claims.push({
        channel: "company",
        benefitId: b.id,
        amountSen: cap,
        poolKey: pool,
        periodKey,
        monthKey: b.perMonthLimitSen != null ? monthKey : null,
        deadline,
        insuredShareSen: 0,
        policyVersionId: input.company.versionId,
      });
    }
  }

  const lockedSen = perBenefit.filter((p) => p.locked).reduce((s, p) => s + p.amountSen, 0);
  const newRows = perBenefit.filter((p) => !p.locked);
  const head = newRows[0] ?? perBenefit[0];
  const common = {
    deadline,
    daysLeft,
    perBenefit,
    citations,
    ...(head ? { benefitId: head.benefitId, benefitName: head.benefitName } : {}),
    ...(head?.limitSen != null ? { limitSen: head.limitSen } : {}),
    ...(head?.remainingAfterSen != null ? { remainingAfterSen: head.remainingAfterSen } : {}),
  };

  if (amountSen > 0) {
    if (passed) {
      return none("deadline_passed", `The claim deadline was ${deadline}; it would have paid ${formatRM(amountSen)}`, { ...common, amountSen });
    }
    const extra: string[] = [];
    if (limited) extra.push("limit reached");
    if (excludedSen > 0) extra.push(`${formatRM(excludedSen)} excluded`);
    const reason = `${newRows.map((p) => `${p.benefitName} ${formatRM(p.amountSen)}`).join(", ")}${extra.length ? ` (${extra.join("; ")})` : ""}`;
    return { outcome: { status: "claimable", amountSen: amountSen + lockedSen, reason, ...common }, claims };
  }
  if (lockedSen > 0) {
    const c = input.lockedClaims.find((x) => x.channel === "company")!;
    return none(
      "locked",
      `${c.status === "paid" ? "Paid" : "Submitted"}${c.submittedAt ? ` on ${c.submittedAt.slice(0, 10)}` : ""}, ${formatRM(lockedSen)}`,
      { ...common, amountSen: lockedSen }
    );
  }
  const kinds = new Set(misses.map((m) => m.kind));
  const first = (k: Miss["kind"]) => misses.find((m) => m.kind === k)!.reason;
  if (assigned.size > 0 || kinds.has("limit")) return none("limit_reached", kinds.has("limit") ? first("limit") : "The benefit limit is used up", common);
  if (kinds.has("frequency")) return none("frequency_exceeded", first("frequency"), common);
  if (kinds.has("preapproval")) return none("needs_review", first("preapproval"), common);
  const best = [...misses].sort((a, b) => MISS_ORDER.indexOf(a.kind) - MISS_ORDER.indexOf(b.kind))[0];
  return none("not_covered", best?.reason ?? "No handbook benefit covers these items", common);
}
