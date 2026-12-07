import type { ReliefItem, ReliefPool } from "../config/reliefs.js";
import type { LineItemFlags } from "../config/policyTypes.js";
import { ageOn } from "../lib/dates.js";
import { formatRM } from "../lib/money.js";
import { allocate, type Ledger } from "./allocate.js";
import type { EngineInput, EngineLineItem, PlannedRelief, TaxItem, TaxOutcome } from "./types.js";

type Match =
  | { ok: true; pool: ReliefPool; item: ReliefItem }
  | { ok: false; review: boolean; reason: string };

const FULLY_REIMBURSED = "Fully reimbursed, so there is nothing left to claim";

/** Find the relief item for a line item, or the most useful reason why there is none. */
function findRelief(input: EngineInput, line: EngineLineItem): Match | null {
  const table = input.reliefTable!;
  const rel = input.member.relationship;
  let fallback: Match | null = null;
  for (const pool of table.pools) {
    for (const item of pool.items) {
      const t = line.expenseType;
      const listed =
        item.expenseTypes.includes(t) || item.excludedExpenseTypes?.includes(t) || item.needsReviewExpenseTypes?.includes(t);
      if (!listed) continue;
      const allowed = item.relationships ?? pool.relationships ?? [];
      if (allowed.length > 0 && !allowed.includes(rel)) {
        fallback ??= { ok: false, review: false, reason: `${item.name} is not available for your ${rel}` };
        continue;
      }
      if (item.excludedExpenseTypes?.includes(t)) {
        fallback = { ok: false, review: false, reason: `${item.name}: this item does not qualify` };
        continue;
      }
      if (item.needsReviewExpenseTypes?.includes(t)) {
        return { ok: false, review: true, reason: `${item.name}: check whether this item qualifies` };
      }
      if (item.childMaxAge != null && rel === "child" && ageOn(input.member.dob, input.receipt.date) > item.childMaxAge) {
        fallback ??= { ok: false, review: false, reason: `${item.name} is for children aged ${item.childMaxAge} and below` };
        continue;
      }
      let unmet: Match | null = null;
      for (const [flag, need] of Object.entries(item.requires ?? {})) {
        if (!need) continue;
        const v = line.flags[flag as keyof LineItemFlags];
        if (v === true) continue;
        if (flag === "seriousDisease") {
          unmet = { ok: false, review: false, reason: "Only treatment of listed serious diseases qualifies. If this was, edit the receipt." };
        } else if (flag === "registeredProvider" && v === undefined) {
          unmet = { ok: false, review: true, reason: `${item.name}: the provider's registration number must be on the receipt` };
        } else {
          unmet = { ok: false, review: false, reason: `${item.name}: condition not met (${flag})` };
        }
        break;
      }
      if (unmet) {
        if (!unmet.ok && unmet.review) return unmet;
        fallback ??= unmet;
        continue;
      }
      return { ok: true, pool, item };
    }
  }
  return fallback;
}

export function runTax(input: EngineInput, ledger: Ledger): { outcome: TaxOutcome; reliefs: PlannedRelief[] } {
  const table = input.reliefTable;
  const ya = Number(input.receipt.date.slice(0, 4));
  const base = {
    expenseDeadline: table ? String(table.filing.expenseDeadline ?? "") || null : null,
    filingNote: table ? String(table.filing.note ?? "") || null : null,
    disclaimer: table?.disclaimer ?? null,
  };
  if (!table || table.yearOfAssessment !== ya) {
    return {
      outcome: { status: "other_year", reliefSen: 0, estTaxSavedSen: 0, reason: `Only YA${table?.yearOfAssessment ?? 2026} rules are loaded`, items: [], ...base },
      reliefs: [],
    };
  }

  const used = new Map<string, number>(Object.entries(input.usage.relief));
  const get = (k: string) => used.get(k) ?? 0;
  const bump = (k: string, n: number) => used.set(k, get(k) + n);

  const items = new Map<string, TaxItem>();
  const touch = (pool: ReliefPool, item: ReliefItem): TaxItem => {
    if (!items.has(item.code)) {
      items.set(item.code, {
        poolCode: pool.code,
        poolName: pool.name,
        itemCode: item.code,
        itemName: item.name,
        reliefSen: 0,
        poolRemainingAfterSen: 0,
        subRemainingAfterSen: null,
        reason: "",
      });
    }
    return items.get(item.code)!;
  };

  // Kept/filed relief records are fixed: count them first.
  const lockedCodes = new Set<string>();
  const conflicts: NonNullable<TaxOutcome["lockedReliefConflicts"]> = [];
  for (const lr of input.lockedReliefs) {
    const pool = table.pools.find((p) => p.code === lr.poolCode);
    const item = pool?.items.find((i) => i.code === lr.itemCode);
    if (!pool || !item) continue;
    const eligible = input.receipt.lineItems.filter((line) => {
      const match = findRelief(input, line);
      return match?.ok && match.pool.code === lr.poolCode && match.item.code === lr.itemCode;
    });
    const available = eligible.reduce((sum, line) => sum + ledger.left(line.id), 0);
    if (lr.amountSen > available) {
      conflicts.push({ poolCode: lr.poolCode, itemCode: lr.itemCode, reliefSen: lr.amountSen, availableSen: available });
    } else {
      const parts = allocate(lr.amountSen, eligible.map((line) => ledger.left(line.id)));
      eligible.forEach((line, i) => ledger.relief.set(line.id, parts[i]));
      ledger.takeRelief(lr.amountSen);
    }
    lockedCodes.add(item.code);
    bump(pool.code, lr.amountSen);
    bump(`${pool.code}:${item.code}`, lr.amountSen);
    const ti = touch(pool, item);
    ti.reliefSen += lr.amountSen;
    ti.locked = true;
    ti.reason = `${lr.status === "filed" ? "Filed" : "Kept"}: ${formatRM(lr.amountSen)}`;
  }

  let anyEligible = false;
  let anyCapped = false;
  let anyPositive = false;
  let review: string | null = null;
  const reasons: string[] = [];

  for (const line of input.receipt.lineItems) {
    const match = findRelief(input, line);
    if (!match) continue;
    if (!match.ok) {
      ledger.note(line.id, `Tax: ${match.reason}`);
      if (match.review) review ??= match.reason;
      else reasons.push(match.reason);
      continue;
    }
    const { pool, item } = match;
    anyEligible = true;
    const ti = touch(pool, item);
    if (lockedCodes.has(item.code)) continue;
    const net = ledger.left(line.id);
    if (net <= 0) {
      ledger.note(line.id, `Tax: ${FULLY_REIMBURSED}`);
      if (!ti.reason) ti.reason = FULLY_REIMBURSED;
      continue;
    }
    const poolRoom = Math.max(0, pool.limitSen - get(pool.code));
    const subRoom = item.subLimitSen == null ? Number.MAX_SAFE_INTEGER : Math.max(0, item.subLimitSen - get(`${pool.code}:${item.code}`));
    const amount = ledger.takeRelief(Math.min(net, poolRoom, subRoom));
    if (amount < net) anyCapped = true;
    if (amount > 0) anyPositive = true;
    bump(pool.code, amount);
    bump(`${pool.code}:${item.code}`, amount);
    ti.reliefSen += amount;
    ledger.relief.set(line.id, amount);
    if (amount === 0) ledger.note(line.id, `Tax: ${pool.name} limit already used`);
    ti.reason =
      amount === 0
        ? `${pool.name} limit already used`
        : `${item.name}, ${item.subLimitSen != null ? `${formatRM(item.subLimitSen)} sub-limit within ` : ""}${formatRM(pool.limitSen)} ${pool.name}`;
  }

  for (const ti of items.values()) {
    const pool = table.pools.find((p) => p.code === ti.poolCode)!;
    const item = pool.items.find((i) => i.code === ti.itemCode)!;
    ti.poolRemainingAfterSen = Math.max(0, pool.limitSen - get(pool.code));
    ti.subRemainingAfterSen = item.subLimitSen == null ? null : Math.max(0, item.subLimitSen - get(`${pool.code}:${item.code}`));
  }

  const list = [...items.values()];
  const reliefSen = list.reduce((s, i) => s + i.reliefSen, 0);
  const estTaxSavedSen = Math.floor((reliefSen * input.profile.marginalTaxRatePercent) / 100);
  let status: TaxOutcome["status"];
  let reason: string;
  if (anyPositive || list.some((i) => i.locked && i.reliefSen > 0)) {
    status = "eligible";
    reason = list.filter((i) => i.reliefSen > 0).map((i) => `${i.itemName} ${formatRM(i.reliefSen)}`).join(", ");
  } else if (review) {
    status = "needs_review";
    reason = review;
  } else if (anyEligible && anyCapped) {
    status = "limit_reached";
    reason = list.find((i) => i.reason && i.reason !== FULLY_REIMBURSED)?.reason ?? "The relief limit is already used";
  } else if (anyEligible) {
    status = "eligible";
    reason = FULLY_REIMBURSED;
  } else {
    status = "not_eligible";
    reason = reasons[0] ?? "No LHDN relief covers these items";
  }

  const reliefs: PlannedRelief[] = list
    .filter((i) => !i.locked && i.reliefSen > 0)
    .map((i) => ({ ya, poolCode: i.poolCode, itemCode: i.itemCode, amountSen: i.reliefSen }));
  return { outcome: { status, reliefSen, estTaxSavedSen, reason, items: list, ...base, ...(conflicts.length ? { lockedReliefConflicts: conflicts } : {}) }, reliefs };
}
