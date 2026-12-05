import { db } from "../db/index.js";
import { allocateReimbursement, checkCompany, checkInsurance, checkTax, periodForDate } from "../rules/index.js";
import { usageByChannel } from "../util.js";
import type { ChannelResult, ReceiptRow } from "../types.js";

interface RuleRows {
  benefits: { category: string; annual_limit_sen: number; reset_month: number; period: number; deadline: string }[];
  insurance: { category: string; covered: 0 | 1; annual_limit_sen: number; exclusion_notes: string }[];
  relief: { category: string; lhdn_section: string; limit_group: string; relief_limit_sen: number; sublimit_sen: number | null; eligibility_notes: string; period: number }[];
}

function loadRules(employer: string, plan: string): RuleRows {
  return {
    benefits: (db
      .prepare("SELECT category, annual_limit_sen, reset_month, period, deadline FROM benefits WHERE employer = ?")
      .all(employer) as RuleRows["benefits"]),
    insurance: (db
      .prepare("SELECT category, covered, annual_limit_sen, exclusion_notes FROM insurance WHERE plan = ?")
      .all(plan) as RuleRows["insurance"]),
    relief: (db
      .prepare("SELECT category, lhdn_section, limit_group, relief_limit_sen, sublimit_sen, eligibility_notes, period FROM relief_rules")
      .all() as RuleRows["relief"]),
  };
}

/**
 * The three-channel check with company-first allocation, period scoping, and
 * idempotent claim writes. Usage read, rule evaluation, claim upsert, and the
 * saved result card all happen in one SQLite transaction.
 *
 * DEMO POLICY (docs/AGENT.md):
 * - Reimbursements (company, insurance) are allocated company-first and never
 *   total more than the receipt amount.
 * - Tax relief is estimated only on what the user paid themselves (the amount
 *   left after company and insurance), per the v2 claim waterfall. Assumes
 *   reimbursed amounts do not qualify for LHDN relief (to be verified).
 * - out_of_pocket counts pending reimbursements as money not yet received;
 *   it is an estimate until claims are submitted/paid.
 *
 * Claim policy: each receipt/channel has one active row.
 * - no row + positive result  → insert pending
 * - pending row + result      → update amount/category/period in place (idempotent)
 * - submitted/paid row        → never touched; the channel's money is committed
 * - rejected row              → stays inactive; a new positive result inserts a fresh pending row
 * A PATCH of the receipt deactivates its pending claims, so the next check
 * recomputes them from the corrected values.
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
  const rules = loadRules(user.employer, user.insurance_plan);

  return db.transaction(() => {
    // Usage excluding this receipt's own active non-rejected claims: a recheck
    // is idempotent whether prior claims were pending, submitted, or paid.
    const own = db
      .prepare(
        `SELECT channel, category, amount_sen FROM claims
         WHERE receipt_id = ? AND is_active = 1 AND status IN ('pending','submitted','paid')`
      )
      .all(receipt.id) as { channel: string; category: string; amount_sen: number }[];

    const all = usageByChannel(receipt.user_id, period);
    const reliefGroups = new Map(
      rules.relief.filter((r) => r.period === period).map((r) => [r.category, r.limit_group])
    );
    for (const c of own) {
      const key =
        c.channel === "company"
          ? all.company
          : c.channel === "insurance"
            ? all.insurance
            : all.taxGroups;
      const k = c.channel === "tax" ? (reliefGroups.get(c.category) ?? c.category) : c.category;
      key[k] = Math.max(0, (key[k] ?? 0) - c.amount_sen);
      if (c.channel === "tax") {
        all.taxCategories[c.category] = Math.max(0, (all.taxCategories[c.category] ?? 0) - c.amount_sen);
      }
    }

    const receiptLike = { category: receipt.category, amount_sen: receipt.amount_sen, date: receipt.receipt_date };
    const periodBenefits = rules.benefits.filter((b) => b.period === period);
    const periodRelief = rules.relief.filter((r) => r.period === period);

    const companyRaw = checkCompany(receiptLike, periodBenefits, all.company[receipt.category] ?? 0);
    const insuranceRaw = checkInsurance(receiptLike, rules.insurance, all.insurance[receipt.category] ?? 0);

    // Company-first allocation: reimbursements never total more than the receipt.
    const alloc = allocateReimbursement(companyRaw.amount_sen, insuranceRaw.amount_sen, receipt.amount_sen);
    const companyResult: ChannelResult = { ...companyRaw, amount_sen: alloc.company };
    const insuranceResult: ChannelResult = { ...insuranceRaw, amount_sen: alloc.insurance };

    // Waterfall step 3: tax relief only on what company and insurance didn't pay.
    const outOfPocketSen = receipt.amount_sen - alloc.company - alloc.insurance;
    const taxGroup = reliefGroups.get(receipt.category) ?? receipt.category;
    const taxResult = checkTax(
      receiptLike,
      periodRelief,
      all.taxGroups[taxGroup] ?? 0,
      all.taxCategories[receipt.category] ?? 0,
      outOfPocketSen
    );

    const results = [companyResult, insuranceResult, taxResult];
    const hasCommittedClaims = own.length > 0; // any submitted/paid claim for this receipt

    // --- claim upsert ---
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
      // no row + zero result, or submitted/paid row: nothing to do
    }

    // Persist the result card: history is retrievable without re-running rules.
    db.prepare(
      `INSERT INTO receipt_checks (receipt_id, out_of_pocket_sen, results_json, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(receipt_id) DO UPDATE SET
         out_of_pocket_sen = excluded.out_of_pocket_sen,
         results_json = excluded.results_json,
         updated_at = excluded.updated_at`
    ).run(
      receipt.id,
      outOfPocketSen,
      JSON.stringify({ out_of_pocket_is_estimate: hasCommittedClaims === false && outOfPocketSen > 0, results })
    );

    return {
      receipt_id: `r_${String(receipt.id).padStart(3, "0")}`,
      out_of_pocket_sen: outOfPocketSen,
      out_of_pocket_is_estimate: !hasCommittedClaims && outOfPocketSen > 0,
      results,
    };
  })();
}

/** Deactivate a receipt's pending claims after an edit (PATCH policy). */
export function invalidatePendingClaims(receiptId: number): void {
  db.prepare(
    "UPDATE claims SET is_active = 0, updated_at = datetime('now') WHERE receipt_id = ? AND is_active = 1 AND status = 'pending'"
  ).run(receiptId);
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
