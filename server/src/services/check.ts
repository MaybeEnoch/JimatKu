import { db } from "../db/index.js";
import { allocateReimbursement, checkCompany, checkInsurance, checkTax, periodForDate } from "../rules/index.js";
import { usageByChannel } from "../util.js";
import type { ChannelResult, ReceiptRow } from "../types.js";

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

/**
 * The three-channel check. DEMO POLICY (docs/AGENT.md):
 * - Committed reimbursement (submitted/paid claims for THIS receipt) is
 *   immutable: allocation only distributes the residual expense around it.
 * - Mutable reimbursement (company-first between pending company/insurance)
 *   never makes the reimbursement total exceed the receipt amount.
 * - Tax relief is estimated only on what the user paid themselves (the amount
 *   left after company and insurance), per the v2 claim waterfall. Assumes
 *   reimbursed amounts do not qualify for LHDN relief (to be verified).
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
} {
  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(receipt.user_id) as { employer: string; insurance_plan: string };

  const period = periodForDate(receipt.receipt_date);
  const rules = loadRules(user.employer, user.insurance_plan, period);

  return db.transaction(() => {
    // This receipt's own active non-rejected claims, split by commitment.
    const own = db
      .prepare(
        `SELECT channel, category, amount_sen, status FROM claims
         WHERE receipt_id = ? AND is_active = 1`
      )
      .all(receipt.id) as { channel: string; category: string; amount_sen: number; status: string }[];
    const ownCommitted = own.filter((c) => c.status === "submitted" || c.status === "paid");
    const ownMutable = own.filter((c) => c.status === "pending");

    // Usage from OTHER receipts: subtract nothing for this receipt (query excludes it).
    const otherUsage = (() => {
      const all = usageByChannel(receipt.user_id, period);
      const reliefGroups = new Map(rules.relief.map((r) => [r.category, r.limit_group]));
      for (const c of own) {
        const map =
          c.channel === "company" ? all.company : c.channel === "insurance" ? all.insurance : all.taxGroups;
        const key = c.channel === "tax" ? (reliefGroups.get(c.category) ?? c.category) : c.category;
        map[key] = Math.max(0, (map[key] ?? 0) - c.amount_sen);
        if (c.channel === "tax") {
          all.taxCategories[c.category] = Math.max(0, (all.taxCategories[c.category] ?? 0) - c.amount_sen);
        }
      }
      return all;
    })();

    const receiptLike = { category: receipt.category, amount_sen: receipt.amount_sen, date: receipt.receipt_date };
    const insuranceRule = rules.insurance.find((r) => r.category === receipt.category);
    const companyRule = rules.benefits.find((b) => b.category === receipt.category);
    const committedCompany = ownCommitted.filter((c) => c.channel === "company").reduce((s, c) => s + c.amount_sen, 0);
    const committedInsurance = ownCommitted.filter((c) => c.channel === "insurance").reduce((s, c) => s + c.amount_sen, 0);
    const committedReimburse = committedCompany + committedInsurance;

    // Residual expense after immutable commitments, floored at zero.
    const residual = Math.max(0, receipt.amount_sen - committedReimburse);

    const companyRaw = checkCompany(receiptLike, rules.benefits, otherUsage.company[receipt.category] ?? 0);
    const insuranceRaw = checkInsurance(receiptLike, rules.insurance, otherUsage.insurance[receipt.category] ?? 0);

    // Mutable allocation on the residual only; committed amounts are added back.
    const mutable = allocateReimbursement(companyRaw.amount_sen, insuranceRaw.amount_sen, residual);
    const companyAmount = Math.min(committedCompany + mutable.company, receipt.amount_sen);
    const insuranceAmount = Math.min(
      committedInsurance + mutable.insurance,
      receipt.amount_sen - companyAmount
    );
    const outOfPocketSen = Math.max(0, receipt.amount_sen - companyAmount - insuranceAmount);

    // Remaining balances reflect final amounts, not pre-allocation estimates.
    const companyRemaining =
      companyRule && companyRaw.remaining_sen !== null
        ? Math.max(
            0,
            companyRule.annual_limit_sen -
              (otherUsage.company[receipt.category] ?? 0) -
              companyAmount
          )
        : companyRaw.remaining_sen;
    const insuranceRemaining =
      insuranceRule && insuranceRule.covered && insuranceRaw.remaining_sen !== null
        ? Math.max(
            0,
            insuranceRule.annual_limit_sen -
              (otherUsage.insurance[receipt.category] ?? 0) -
              insuranceAmount
          )
        : insuranceRaw.remaining_sen;

    const companyResult: ChannelResult = {
      ...companyRaw,
      amount_sen: companyAmount,
      remaining_sen: companyRemaining,
    };
    const insuranceResult: ChannelResult = {
      ...insuranceRaw,
      amount_sen: insuranceAmount,
      remaining_sen: insuranceRemaining,
    };

    // Waterfall step 3: tax relief only on what company and insurance didn't pay.
    // otherUsage already excludes this receipt's own tax claims, so rechecks
    // are idempotent for the shared group and the category sub-limit.
    const taxGroup = rules.relief.find((r) => r.category === receipt.category)?.limit_group ?? receipt.category;
    const taxResult = checkTax(
      receiptLike,
      rules.relief,
      otherUsage.taxGroups[taxGroup] ?? 0,
      otherUsage.taxCategories[receipt.category] ?? 0,
      outOfPocketSen
    );

    const results = [companyResult, insuranceResult, taxResult];

    // --- claim upsert (only mutable/pending rows change) ---
    const active = db
      .prepare("SELECT id, channel, status FROM claims WHERE receipt_id = ? AND is_active = 1")
      .all(receipt.id) as { id: number; channel: string; status: string }[];
    const insert = db.prepare(
      "INSERT INTO claims (receipt_id, channel, status, amount_sen, category, period, is_active) VALUES (?, ?, 'pending', ?, ?, ?, 1)"
    );
    const updatePending = db.prepare(
      "UPDATE claims SET amount_sen = ?, category = ?, period = ?, updated_at = datetime('now') WHERE id = ?"
    );

    for (const result of results) {
      const existing = active.find((a) => a.channel === result.channel);
      if (!existing && result.amount_sen > 0) {
        insert.run(receipt.id, result.channel, result.amount_sen, receipt.category, period);
      } else if (existing && existing.status === "pending") {
        if (result.amount_sen > 0) {
          updatePending.run(result.amount_sen, receipt.category, period, existing.id);
        } else {
          db.prepare("UPDATE claims SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(existing.id);
        }
      }
      // submitted/paid rows: never touched (immutable commitments)
      // rejected rows: inactive; a new positive result inserts a fresh pending row
    }

    // Invariant: recorded reimbursement for this receipt never exceeds the
    // receipt, whatever the mix of pending/submitted/paid rows.
    const recorded = db
      .prepare(
        `SELECT COALESCE(SUM(amount_sen), 0) AS total FROM claims
         WHERE receipt_id = ? AND is_active = 1 AND channel IN ('company','insurance')
           AND status IN ('pending','submitted','paid')`
      )
      .get(receipt.id) as { total: number };
    if (recorded.total > receipt.amount_sen) {
      throw new Error(
        `allocation invariant violated: RM${recorded.total / 100} recorded against RM${receipt.amount_sen / 100} receipt`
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

    // Persist the result card.
    db.prepare(
      `INSERT INTO receipt_checks (receipt_id, out_of_pocket_sen, results_json, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(receipt_id) DO UPDATE SET
         out_of_pocket_sen = excluded.out_of_pocket_sen,
         results_json = excluded.results_json,
         updated_at = excluded.updated_at`
    ).run(receipt.id, outOfPocketSen, JSON.stringify({ out_of_pocket_is_estimate: isEstimate, results }));

    return {
      receipt_id: `r_${String(receipt.id).padStart(3, "0")}`,
      out_of_pocket_sen: outOfPocketSen,
      out_of_pocket_is_estimate: isEstimate,
      results,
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
