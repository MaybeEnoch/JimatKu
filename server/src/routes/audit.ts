/**
 * /api/audit/prefiling — run rules R1–R6 on the user's own data (proposal 6.4).
 * Findings can be dismissed (marked as resolved by the user); dismissed ones come
 * back when their underlying data changes. Code decides, no AI.
 */
import { createHash } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { getTaxFacts } from "../config/taxFacts.js";
import { getReliefTable } from "../config/reliefs.js";
import { runPrefilingChecks, type PrefilingInput } from "../engine/prefiling.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest } from "../lib/errors.js";

export const auditRouter = Router();

// Migration-less storage: dismissed findings live in their own table (v5).
// (Table created in migrations.ts as part of v3 Phase 3: audit_findings.)

interface ReliefRow {
  id: number;
  receipt_id: number;
  pool_code: string;
  item_code: string;
  amount_sen: number;
  status: string;
  file_id: string | null;
}

interface ReceiptRow {
  id: number;
  receipt_date: string | null;
  merchant_name: string | null;
  receipt_no: string | null;
  total_sen: number;
}

interface LineItemRow {
  id: number;
  receipt_id: number;
  expense_type: string;
  amount_sen: number;
  flags_json: string;
}

interface ClaimRow {
  id: number;
  receipt_id: number;
  channel: string;
  amount_sen: number;
  status: string;
}

export function gatherInput(ya: number): PrefilingInput | null {
  const facts = getTaxFacts();
  if (!facts) return null;
  const table = getReliefTable(ya);
  const from = `${ya}-01-01`;
  const to = `${ya}-12-31`;

  const reliefRecords = (
    db
      .prepare(
        `SELECT tr.id, tr.receipt_id, tr.pool_code, tr.item_code, tr.amount_sen, tr.status, r.file_id
           FROM tax_relief_records tr JOIN receipts r ON r.id = tr.receipt_id
          WHERE tr.user_id = ? AND tr.ya = ?`
      )
      .all(currentUserId(), ya) as ReliefRow[]
  ).map((r) => ({
    id: r.id,
    receiptId: r.receipt_id,
    poolCode: r.pool_code,
    itemCode: r.item_code,
    amountSen: r.amount_sen,
    status: r.status,
    hasReceiptFile: r.file_id != null,
  }));

  const receipts = db
    .prepare(
      `SELECT id, receipt_date, merchant_name, receipt_no, total_sen FROM receipts
        WHERE user_id = ? AND status IN ('needs_review','ready','checked')`
    )
    .all(currentUserId()) as ReceiptRow[];

  const lineItems = db
    .prepare(
      `SELECT id, receipt_id, expense_type, amount_sen, flags_json FROM receipt_line_items
        WHERE receipt_id IN (SELECT id FROM receipts WHERE user_id = ?)`
    )
    .all(currentUserId()) as LineItemRow[];

  const byReceipt = new Map<number, LineItemRow[]>();
  for (const li of lineItems) {
    byReceipt.set(li.receipt_id, [...(byReceipt.get(li.receipt_id) ?? []), li]);
  }

  const claims = (
    db
      .prepare(
        `SELECT id, receipt_id, channel, amount_sen, status FROM claims WHERE user_id = ?`
      )
      .all(currentUserId()) as ClaimRow[]
  ).map((c) => ({ id: c.id, receiptId: c.receipt_id, channel: c.channel as "company" | "insurance", amountSen: c.amount_sen, status: c.status }));

  const limits: PrefilingInput["limits"] = table
    ? table.pools.flatMap((p) =>
        p.items.map((i) => ({
          poolCode: p.code,
          poolLimitSen: p.limitSen,
          itemCode: i.code,
          itemSubLimitSen: i.subLimitSen,
        }))
      )
    : [];

  return {
    ya,
    from,
    to,
    reliefRecords,
    receipts: receipts.map((r) => ({
      id: r.id,
      receiptDate: r.receipt_date,
      merchantName: r.merchant_name,
      receiptNo: r.receipt_no,
      totalSen: r.total_sen,
      lineItems: (byReceipt.get(r.id) ?? []).map((li) => ({
        id: li.id,
        expenseType: li.expense_type,
        amountSen: li.amount_sen,
        flags: JSON.parse(li.flags_json || "{}") as Record<string, boolean>,
      })),
    })),
    claims,
    limits,
  };
}

// GET /api/audit/prefiling?ya=2026
auditRouter.get(
  "/prefiling",
  asyncHandler(async (req, res) => {
    const { ya } = z.object({ ya: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query);
    const year = ya ?? getTaxFacts()?.taxYear ?? 2026;
    const input = gatherInput(year);
    if (!input) throw badRequest("facts_unavailable", "config/tax_facts.json failed to load");
    const findings = runPrefilingChecks(input);
    // Two user states per finding: dismissed (resolved/ignored) and later
    // ("I have the paper receipt, I'll upload it later" — pending, not high).
    const stateRows = db
      .prepare(`SELECT finding_id, dismissed, later, updated_at FROM audit_findings WHERE user_id = ? AND ya = ?`)
      .all(currentUserId(), year) as { finding_id: string; dismissed: number; later: number; updated_at: string | null }[];
    const currentStates = stateRows.filter(r => findings.some(f => f.findingId === r.finding_id && fingerprint(input, f.findingId) === r.updated_at));
    const dismissed = new Set(currentStates.filter((r) => r.dismissed === 1).map((r) => r.finding_id));
    const later = new Set(currentStates.filter((r) => r.later === 1 && r.dismissed === 0).map((r) => r.finding_id));

    const dismissedFindings = findings.filter((f) => dismissed.has(f.findingId));
    const pendingFindings = findings.filter((f) => later.has(f.findingId) && !dismissed.has(f.findingId));
    const open = findings.filter((f) => !dismissed.has(f.findingId) && !later.has(f.findingId));
    // A dismissed/deferred finding is still a finding, not proof of readiness.
    res.json({
      ya: year,
      checksPassed: findings.length === 0,
      greenTick: findings.length === 0,
      openFindings: open,
      pendingFindings,
      pendingCount: pendingFindings.length,
      dismissedCount: dismissedFindings.length,
    });
  })
);

// Store the evidence fingerprint, so changes reopen a dismissed/deferred warning.
function fingerprint(input: PrefilingInput, findingId: string): string {
  const target = Number(findingId.split(":")[1]);
  return createHash("sha256").update(JSON.stringify({
    findings: runPrefilingChecks(input).filter(f => f.findingId === findingId),
    receipt: input.receipts.find(r => r.id === target),
    claims: input.claims.filter(c => c.receiptId === target),
    reliefs: input.reliefRecords.filter(r => r.receiptId === target),
  })).digest("hex");
}
for (const action of ["dismiss", "later", "restore"] as const) {
  auditRouter.post(`/prefiling/:findingId/${action}`, asyncHandler(async (req, res) => {
    const findingId = z.string().min(1).max(120).parse(req.params.findingId);
    const { ya } = z.object({ ya: z.coerce.number().int().min(2000).max(2100).default(getTaxFacts()?.taxYear ?? 2026) }).parse(req.query);
    const input = gatherInput(ya);
    if (!input || !runPrefilingChecks(input).some(f => f.findingId === findingId)) throw badRequest("finding_not_found", "this finding no longer exists");
    db.prepare(`INSERT INTO audit_findings (user_id, ya, finding_id, dismissed, later, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, ya, finding_id) DO UPDATE SET dismissed = excluded.dismissed, later = excluded.later, updated_at = excluded.updated_at`)
      .run(currentUserId(), ya, findingId, action === "dismiss" ? 1 : 0, action === "later" ? 1 : 0, fingerprint(input, findingId));
    res.json({ status: "ok" });
  }));
}
