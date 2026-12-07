/**
 * Pre-filing check (proposal 6.4): rules R1–R6 run on the user's own data.
 * Rule-based only — code decides, no AI. Each finding has a severity, a plain
 * explanation and a "Fix it" link. Step 6 shows a green tick only when no High
 * finding is open.
 */

export const RULE_IDS = ["R1", "R2", "R3", "R4", "R5", "R6"] as const;
export type RuleId = (typeof RULE_IDS)[number];

export interface AuditFact {
  rule: RuleId;
  /** The record the finding is about (receipt id / claim id / line id). */
  targetId: number;
  /** Extra anchor for the Fix-it link (e.g. line position). */
  lineId?: number;
  severity: "high" | "medium" | "low";
  /** i18n key: audit.R#.message, filled with values below. */
  values: Record<string, string | number>;
}


/** Input for the pure engine — the route gathers rows, the engine decides. */
export interface PrefilingInput {
  ya: number;
  from: string;
  to: string;
  /** Relief records in the YA with their receipt linkage and status. */
  reliefRecords: {
    id: number;
    receiptId: number;
    poolCode: string;
    itemCode: string;
    amountSen: number;
    status: string;
    /** receipt has an image attached (file_id not null) */
    hasReceiptFile: boolean;
  }[];
  /** Receipt headers + line items, only what the rules need. */
  receipts: {
    id: number;
    receiptDate: string | null;
    merchantName: string | null;
    receiptNo: string | null;
    totalSen: number;
    lineItems: { id: number; expenseType: string; amountSen: number; flags: Record<string, boolean> }[];
  }[];
  /** Company claims in the YA (paid ones trigger R3). */
  claims: {
    id: number;
    receiptId: number;
    channel: "company" | "insurance";
    amountSen: number;
    status: string;
  }[];
  /** Active relief config: item sub-limits and caps for R2. */
  limits: { poolCode: string; poolLimitSen: number; itemCode: string; itemSubLimitSen: number | null }[];
}

export interface PrefilingFinding extends AuditFact {
  /** Stable id for open/dismissed tracking: `${rule}:${targetId}:${lineId ?? 0}`. */
  findingId: string;
}

const RULE_SEVERITY: Record<RuleId, "high" | "medium" | "low"> = {
  R1: "high",
  R2: "medium",
  R3: "high",
  R4: "medium",
  R5: "low",
  R6: "low",
};

export const ruleSeverity = (r: RuleId) => RULE_SEVERITY[r];

/** Dismissed findings are excluded by the route; the engine itself stays pure. */
export function runPrefilingChecks(input: PrefilingInput): PrefilingFinding[] {
  const findings: PrefilingFinding[] = [];
  const push = (f: AuditFact) =>
    findings.push({ ...f, severity: RULE_SEVERITY[f.rule], findingId: `${f.rule}:${f.targetId}:${f.lineId ?? 0}` });

  // ---- R2 first (limits): aggregate relief per item vs sub-limit, per pool vs cap.
  const poolUsed = new Map<string, number>();
  const itemUsed = new Map<string, number>();
  for (const r of input.reliefRecords) {
    if (r.status === "cancelled") continue;
    poolUsed.set(r.poolCode, (poolUsed.get(r.poolCode) ?? 0) + r.amountSen);
    itemUsed.set(`${r.poolCode}:${r.itemCode}`, (itemUsed.get(`${r.poolCode}:${r.itemCode}`) ?? 0) + r.amountSen);
  }
  for (const lim of input.limits) {
    const itemTotal = itemUsed.get(`${lim.poolCode}:${lim.itemCode}`) ?? 0;
    if (lim.itemSubLimitSen != null && itemTotal > lim.itemSubLimitSen) {
      // Over a sub-limit: attach to the largest relief record in that item.
      const target = input.reliefRecords
        .filter((r) => r.poolCode === lim.poolCode && r.itemCode === lim.itemCode && r.status !== "cancelled")
        .sort((a, b) => b.amountSen - a.amountSen)[0];
      if (target) {
        push({
          rule: "R2",
          targetId: target.receiptId,
          severity: "medium",
          values: { item: `${lim.poolCode}:${lim.itemCode}`, claimed: itemTotal, limit: lim.itemSubLimitSen },
        });
      }
    }
    const poolTotal = poolUsed.get(lim.poolCode) ?? 0;
    if (poolTotal > lim.poolLimitSen) {
      const target = input.reliefRecords
        .filter((r) => r.poolCode === lim.poolCode && r.status !== "cancelled")
        .sort((a, b) => b.amountSen - a.amountSen)[0];
      if (target) {
        push({
          rule: "R2",
          targetId: target.receiptId,
          severity: "medium",
          values: { item: lim.poolCode, claimed: poolTotal, limit: lim.poolLimitSen },
        });
      }
    }
  }

  const receiptById = new Map(input.receipts.map((r) => [r.id, r]));

  for (const rec of input.reliefRecords) {
    if (rec.status === "cancelled") continue;

    // R1: claimed relief but no receipt attached.
    if (!rec.hasReceiptFile) {
      push({ rule: "R1", targetId: rec.receiptId, severity: "high", values: { claimed: rec.amountSen } });
    }

    const reimbursed = input.claims.filter(c => c.receiptId === rec.receiptId && c.status === "paid").reduce((sum, c) => sum + c.amountSen, 0);
    const claimed = input.reliefRecords.filter(r => r.receiptId === rec.receiptId && r.status !== "cancelled").reduce((sum, r) => sum + r.amountSen, 0);
    const claimable = Math.max(0, (receiptById.get(rec.receiptId)?.totalSen ?? 0) - reimbursed);
    if (reimbursed > 0 && claimed > claimable) {
      push({ rule: "R3", targetId: rec.receiptId, severity: "high", values: { reimbursed, claimable } });
    }

    // R4: receipt dated outside the tax year.
    const rc = receiptById.get(rec.receiptId);
    if (rc?.receiptDate && (rc.receiptDate < input.from || rc.receiptDate > input.to)) {
      push({ rule: "R4", targetId: rec.receiptId, severity: "medium", values: { date: rc.receiptDate, ya: input.ya } });
    }
  }

  // R5: possible duplicates — same merchant + date + total, or same merchant + receipt number.
  const seen = new Map<string, number[]>();
  for (const r of input.receipts) {
    const keys = [
      r.merchantName && r.receiptDate && r.totalSen > 0 ? `${r.merchantName}|${r.receiptDate}|${r.totalSen}` : null,
      r.merchantName && r.receiptNo ? `${r.merchantName}|#${r.receiptNo}` : null,
    ].filter((k): k is string => k != null);
    for (const k of keys) {
      seen.set(k, [...(seen.get(k) ?? []), r.id]);
    }
  }
  const dupReported = new Set<number>();
  for (const ids of seen.values()) {
    if (ids.length > 1 && !ids.every((id) => dupReported.has(id))) {
      ids.forEach((id) => dupReported.add(id));
      push({ rule: "R5", targetId: ids[0], severity: "low", values: { other: ids[1] } });
    }
  }

  // R6: cosmetic / non-eligible items (dental_cosmetic flag set by the extractor).
  for (const r of input.receipts) {
    for (const li of r.lineItems) {
      if (li.flags.cosmetic || li.expenseType === "dental_cosmetic") {
        push({ rule: "R6", targetId: r.id, lineId: li.id, severity: "low", values: { item: li.expenseType } });
      }
    }
  }

  // Deduplicate by findingId (a receipt can trip the same rule twice).
  const byId = new Map(findings.map((f) => [f.findingId, f]));
  return [...byId.values()];
}
