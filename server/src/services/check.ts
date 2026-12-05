import { db } from "../db/index.js";
import { allocateReimbursement, checkCompany, checkInsurance, checkTax, periodForDate } from "../rules/index.js";
import { usageByChannel } from "../util.js";
import type { Channel, ChannelResult, GroupResult, ReceiptRow } from "../types.js";

interface RuleRows {
  benefits: { category: string; annual_limit_sen: number; reset_month: number; period: number; deadline: string }[];
  insurance: { category: string; covered: 0 | 1; annual_limit_sen: number; exclusion_notes: string; period: number }[];
  relief: { category: string; lhdn_section: string; limit_group: string; relief_limit_sen: number; sublimit_sen: number | null; eligibility_notes: string; period: number }[];
}

function loadRules(employer: string, plan: string, period: number): RuleRows {
  return {
    benefits: (db
      .prepare("SELECT category, annual_limit_sen, reset_month, period, deadline FROM benefits WHERE employer = ? AND period = ?")
      .all(employer, period) as RuleRows["benefits"]),
    insurance: (db
      .prepare("SELECT category, covered, annual_limit_sen, exclusion_notes, period FROM insurance WHERE plan = ? AND period = ?")
      .all(plan, period) as RuleRows["insurance"]),
    relief: (db
      .prepare("SELECT category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen, eligibility_notes, period FROM relief_rules WHERE period = ?")
      .all(period) as RuleRows["relief"]),
  };
}

/** A receipt's line items summed per category, in order of first appearance. */
export function categoryGroups(receiptId: number): { category: string; amount_sen: number }[] {
  const rows = db
    .prepare("SELECT category, amount_sen FROM receipt_items WHERE receipt_id = ? ORDER BY position, id")
    .all(receiptId) as { category: string; amount_sen: number }[];
  const groups = new Map<string, number>();
  for (const r of rows) groups.set(r.category, (groups.get(r.category) ?? 0) + r.amount_sen);
  return [...groups].map(([category, amount_sen]) => ({ category, amount_sen }));
}

/**
 * One result per channel for the whole receipt, so a client that reads only
 * `results` keeps working. A one-group receipt returns its group's results
 * unchanged; with several groups, amounts are summed and reasons are labelled
 * by category (per-category remaining balances don't add up, so remaining is null).
 */
function aggregate(groups: GroupResult[]): ChannelResult[] {
  if (groups.length === 1) return groups[0].results;
  const channels: Channel[] = ["company", "insurance", "tax"];
  return channels.map((channel) => {
    const rs = groups.map((g) => ({ category: g.category, r: g.results.find((x) => x.channel === channel)! }));
    const paying = rs.filter((x) => x.r.amount_sen > 0);
    const status =
      paying[0]?.r.status ?? rs.find((x) => x.r.status === "limit_reached")?.r.status ?? rs[0].r.status;
    return {
      channel,
      status,
      amount_sen: rs.reduce((s, x) => s + x.r.amount_sen, 0),
      remaining_sen: null,
      reason: rs.map((x) => `${x.category}: ${x.r.reason}`).join("; "),
      deadline: (paying[0] ?? rs.find((x) => x.r.deadline))?.r.deadline,
    };
  });
}

/**
 * The claim waterfall, once per category group of the receipt's line items.
 * DEMO POLICY (docs/AGENT.md):
 * - Committed reimbursement (submitted/paid claims for THIS receipt and
 *   category) is immutable: allocation only distributes the residual around it.
 * - Mutable reimbursement (company-first between pending company/insurance)
 *   never makes a group's reimbursement exceed the group's amount.
 * - Tax relief is estimated only on what the user paid themselves (the amount
 *   left after company and insurance), per the v2 claim waterfall. Assumes
 *   reimbursed amounts do not qualify for LHDN relief (to be verified).
 * - Groups run in order; tax relief taken by an earlier group counts against
 *   a later group in the same shared pool (e.g. dental + medical lines).
 * - out_of_pocket is an estimate while any reimbursement claim is pending;
 *   it is definitive only when none are pending (submitted/paid/rejected/none).
 *
 * The usage read, rule evaluation, claim upsert, and saved result card all
 * happen in one SQLite transaction. The returned allocation is exactly what
 * is persisted; the reimbursement-total invariant is asserted against actual
 * claim rows before commit.
 */
export function runCheck(receipt: ReceiptRow): {
  receipt_id: string;
  out_of_pocket_sen: number;
  out_of_pocket_is_estimate: boolean;
  results: ChannelResult[];
  groups: GroupResult[];
} {
  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(receipt.user_id) as { employer: string; insurance_plan: string };

  const period = periodForDate(receipt.receipt_date);
  const rules = loadRules(user.employer, user.insurance_plan, period);

  return db.transaction(() => {
    const groupAmounts = categoryGroups(receipt.id);
    const itemsTotal = groupAmounts.reduce((s, g) => s + g.amount_sen, 0);

    // This receipt's own active claims (any category).
    const own = db
      .prepare(
        `SELECT channel, category, amount_sen, status FROM claims
         WHERE receipt_id = ? AND is_active = 1`
      )
      .all(receipt.id) as { channel: string; category: string; amount_sen: number; status: string }[];

    // Usage from OTHER receipts: this receipt's own claims are subtracted out.
    const reliefGroups = new Map(rules.relief.map((r) => [r.category, r.limit_group]));
    const otherUsage = usageByChannel(receipt.user_id, period);
    for (const c of own) {
      const map =
        c.channel === "company" ? otherUsage.company : c.channel === "insurance" ? otherUsage.insurance : otherUsage.taxGroups;
      const key = c.channel === "tax" ? (reliefGroups.get(c.category) ?? c.category) : c.category;
      map[key] = Math.max(0, (map[key] ?? 0) - c.amount_sen);
      if (c.channel === "tax") {
        otherUsage.taxCategories[c.category] = Math.max(0, (otherUsage.taxCategories[c.category] ?? 0) - c.amount_sen);
      }
    }

    // Tax relief taken by earlier groups of this receipt, per shared pool.
    const thisReceiptTax: Record<string, number> = {};

    const groups: GroupResult[] = groupAmounts.map(({ category, amount_sen: amount }) => {
      const committed = (channel: string) =>
        own
          .filter((c) => c.category === category && c.channel === channel && (c.status === "submitted" || c.status === "paid"))
          .reduce((s, c) => s + c.amount_sen, 0);
      const committedCompany = committed("company");
      const committedInsurance = committed("insurance");
      const residual = Math.max(0, amount - committedCompany - committedInsurance);

      const like = { category, amount_sen: amount, date: receipt.receipt_date };
      const companyRule = rules.benefits.find((b) => b.category === category);
      const insuranceRule = rules.insurance.find((r) => r.category === category);
      const companyRaw = checkCompany(like, rules.benefits, otherUsage.company[category] ?? 0);
      const insuranceRaw = checkInsurance(like, rules.insurance, otherUsage.insurance[category] ?? 0);

      // Mutable allocation on the residual only; committed amounts are added back.
      const mutable = allocateReimbursement(companyRaw.amount_sen, insuranceRaw.amount_sen, residual);
      const companyAmount = Math.min(committedCompany + mutable.company, amount);
      const insuranceAmount = Math.min(committedInsurance + mutable.insurance, amount - companyAmount);
      const outOfPocket = Math.max(0, amount - companyAmount - insuranceAmount);

      // Remaining balances reflect final amounts, not pre-allocation estimates.
      const companyResult: ChannelResult = {
        ...companyRaw,
        amount_sen: companyAmount,
        remaining_sen:
          companyRule && companyRaw.remaining_sen !== null
            ? Math.max(0, companyRule.annual_limit_sen - (otherUsage.company[category] ?? 0) - companyAmount)
            : companyRaw.remaining_sen,
      };
      const insuranceResult: ChannelResult = {
        ...insuranceRaw,
        amount_sen: insuranceAmount,
        remaining_sen:
          insuranceRule && insuranceRule.covered && insuranceRaw.remaining_sen !== null
            ? Math.max(0, insuranceRule.annual_limit_sen - (otherUsage.insurance[category] ?? 0) - insuranceAmount)
            : insuranceRaw.remaining_sen,
      };

      // Waterfall step 3: tax relief only on what company and insurance didn't pay.
      const pool = reliefGroups.get(category) ?? category;
      const taxResult = checkTax(
        like,
        rules.relief,
        (otherUsage.taxGroups[pool] ?? 0) + (thisReceiptTax[pool] ?? 0),
        otherUsage.taxCategories[category] ?? 0,
        outOfPocket
      );
      thisReceiptTax[pool] = (thisReceiptTax[pool] ?? 0) + taxResult.amount_sen;

      return { category, amount_sen: amount, out_of_pocket_sen: outOfPocket, results: [companyResult, insuranceResult, taxResult] };
    });

    // --- claim upsert: one active row per channel AND category group ---
    const active = db
      .prepare("SELECT id, channel, category, status FROM claims WHERE receipt_id = ? AND is_active = 1")
      .all(receipt.id) as { id: number; channel: string; category: string; status: string }[];
    const insert = db.prepare(
      "INSERT INTO claims (receipt_id, channel, status, amount_sen, category, period, is_active) VALUES (?, ?, 'pending', ?, ?, ?, 1)"
    );
    const updatePending = db.prepare(
      "UPDATE claims SET amount_sen = ?, period = ?, updated_at = datetime('now') WHERE id = ?"
    );
    const deactivate = db.prepare("UPDATE claims SET is_active = 0, updated_at = datetime('now') WHERE id = ?");

    for (const group of groups) {
      for (const result of group.results) {
        const existing = active.find((a) => a.channel === result.channel && a.category === group.category);
        if (!existing && result.amount_sen > 0) {
          insert.run(receipt.id, result.channel, result.amount_sen, group.category, period);
        } else if (existing && existing.status === "pending") {
          if (result.amount_sen > 0) updatePending.run(result.amount_sen, period, existing.id);
          else deactivate.run(existing.id);
        }
        // submitted/paid rows: never touched (immutable commitments)
      }
    }
    // A pending claim for a category no longer on the receipt is obsolete.
    const categories = new Set(groups.map((g) => g.category));
    for (const a of active) {
      if (a.status === "pending" && !categories.has(a.category)) deactivate.run(a.id);
    }

    // Invariant: recorded reimbursement never exceeds what the line items add up to.
    const recorded = db
      .prepare(
        `SELECT COALESCE(SUM(amount_sen), 0) AS total FROM claims
         WHERE receipt_id = ? AND is_active = 1 AND channel IN ('company','insurance')
           AND status IN ('pending','submitted','paid')`
      )
      .get(receipt.id) as { total: number };
    if (recorded.total > itemsTotal) {
      throw new Error(
        `allocation invariant violated: RM${recorded.total / 100} recorded against RM${itemsTotal / 100} of line items`
      );
    }

    // Estimate flag: true while ANY reimbursement claim on this receipt is
    // still pending (money not yet received), including a zero remainder.
    const pendingReimburse = db
      .prepare(
        `SELECT COUNT(*) AS n FROM claims
         WHERE receipt_id = ? AND is_active = 1 AND channel IN ('company','insurance') AND status = 'pending'`
      )
      .get(receipt.id) as { n: number };
    const isEstimate = pendingReimburse.n > 0;

    const results = aggregate(groups);
    const outOfPocketSen = groups.reduce((s, g) => s + g.out_of_pocket_sen, 0);

    // Persist the result card.
    db.prepare(
      `INSERT INTO receipt_checks (receipt_id, out_of_pocket_sen, results_json, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(receipt_id) DO UPDATE SET
         out_of_pocket_sen = excluded.out_of_pocket_sen,
         results_json = excluded.results_json,
         updated_at = excluded.updated_at`
    ).run(receipt.id, outOfPocketSen, JSON.stringify({ out_of_pocket_is_estimate: isEstimate, results, groups }));

    return {
      receipt_id: `r_${String(receipt.id).padStart(3, "0")}`,
      out_of_pocket_sen: outOfPocketSen,
      out_of_pocket_is_estimate: isEstimate,
      results,
      groups,
    };
  })();
}

/**
 * Deactivate a receipt's pending claims AND its saved result card after an
 * edit (PATCH policy). History must not present stale results as current.
 */
export function invalidatePendingClaims(receiptId: number): void {
  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE claims SET is_active = 0, updated_at = datetime('now') WHERE receipt_id = ? AND is_active = 1 AND status = 'pending'"
    ).run(receiptId);
    db.prepare("DELETE FROM receipt_checks WHERE receipt_id = ?").run(receiptId);
  });
  tx();
}

/** True when the receipt has committed (submitted/paid) financial history. */
export function hasCommittedClaims(receiptId: number): boolean {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM claims WHERE receipt_id = ? AND is_active = 1 AND status IN ('submitted','paid')"
    )
    .get(receiptId) as { n: number };
  return row.n > 0;
}
