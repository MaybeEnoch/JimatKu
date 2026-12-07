import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today, diffDays } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { checkReceipt } from "../services/checkReceipt.js";

export const claimsRouter = Router();

interface ClaimRow {
  id: number;
  user_id: number;
  receipt_id: number;
  check_id: number | null;
  channel: string;
  benefit_id: string | null;
  policy_version_id: number | null;
  period_key: string;
  pool_key: string;
  member_id: number | null;
  amount_sen: number;
  status: string;
  deadline: string | null;
  submitted_at: string | null;
  paid_at: string | null;
  rejected_reason: string | null;
}

const rowApi = (c: ClaimRow, merchantName: string | null, receiptDate: string | null, benefitName: string | null, memberName: string | null) => ({
  id: c.id,
  receiptId: c.receipt_id,
  channel: c.channel,
  benefitId: c.benefit_id,
  benefitName,
  memberName,
  amountSen: c.amount_sen,
  status: c.status,
  deadline: c.deadline,
  daysLeft: c.deadline ? diffDays(c.deadline, today()) : null,
  submittedAt: c.submitted_at,
  paidAt: c.paid_at,
  rejectedReason: c.rejected_reason,
  merchantName,
  receiptDate,
});

/** Allowed transitions of the claim state machine. */
const TRANSITIONS: Record<string, string[]> = {
  pending: ["submitted", "cancelled"],
  submitted: ["paid", "rejected"],
  rejected: ["pending"],
  paid: [],
  cancelled: [],
};

const listQuerySchema = z.object({
  status: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v.split(",").map((s) => s.trim()).filter(Boolean)
        : ["pending", "submitted", "paid", "rejected"]
    ),
  channel: z.enum(["company", "insurance"]).optional(),
});

// GET /api/claims — includes submitted/paid so "Mark paid" stays reachable.
claimsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const placeholders = query.status!.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT c.*, r.merchant_name, r.receipt_date
         FROM claims c
         LEFT JOIN receipts r ON r.id = c.receipt_id
         WHERE c.user_id = ${currentUserId()}
           AND c.status IN (${placeholders})
           ${query.channel ? "AND c.channel = ?" : ""}
         ORDER BY c.id DESC`
      )
      .all(...query.status!, ...(query.channel ? [query.channel] : [])) as (ClaimRow & {
      merchant_name: string | null;
      receipt_date: string | null;
    })[];

    const benefitNames = new Map<string, string>();
    const benefitKey = (c: ClaimRow) => `${c.policy_version_id}:${c.benefit_id}`;
    const memberNames = new Map<number, string>();
    for (const row of rows) {
      if (row.benefit_id && !benefitNames.has(benefitKey(row))) {
        const pv = row.policy_version_id
          ? (db.prepare("SELECT config_json FROM policy_versions WHERE id = ?").get(row.policy_version_id) as
              | { config_json: string }
              | undefined)
          : undefined;
        if (pv) {
          try {
            const config = JSON.parse(pv.config_json) as { benefits?: { id: string; name: string }[] };
            const benefit = config.benefits?.find((b) => b.id === row.benefit_id);
            if (benefit) benefitNames.set(benefitKey(row), benefit.name);
          } catch {
            // ignore malformed config
          }
        }
      }
      if (row.member_id && !memberNames.has(row.member_id)) {
        const m = db.prepare("SELECT name FROM family_members WHERE id = ?").get(row.member_id) as
          | { name: string }
          | undefined;
        if (m) memberNames.set(row.member_id, m.name);
      }
    }

    res.json(
      rows.map((c) =>
        rowApi(c, c.merchant_name, c.receipt_date, benefitNames.get(benefitKey(c)) ?? null, memberNames.get(c.member_id ?? -1) ?? null)
      )
    );
  })
);

const patchSchema = z.object({
  status: z.enum(["pending", "submitted", "paid", "rejected", "cancelled"]),
  rejectedReason: z.string().max(500).optional(),
});

// PATCH /api/claims/:id — state machine enforced, timestamps set, one transaction.
claimsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid claim id");
    const body = patchSchema.parse(req.body ?? {});

    const claim = db
      .prepare("SELECT * FROM claims WHERE id = ? AND user_id = ?")
      .get(id, currentUserId()) as ClaimRow | undefined;
    if (!claim) throw notFound("not_found", "claim not found");

    const packed = db.prepare(`SELECT p.id FROM claim_packs p JOIN claim_pack_items i ON i.pack_id = p.id
      WHERE i.receipt_id = ? AND p.status IN ('submitted','paid')`).get(claim.receipt_id);
    if (claim.channel === "company" && packed) throw conflict("pack_locked", "update this claim through its claim pack");
    const allowed = TRANSITIONS[claim.status] ?? [];
    if (!allowed.includes(body.status)) {
      throw conflict("invalid_transition", `cannot move claim from ${claim.status} to ${body.status}`);
    }
    // A hand-added entry has no receipt to give HR or the insurer yet.
    if (body.status === "submitted") {
      const receipt = db.prepare("SELECT file_id FROM receipts WHERE id = ?").get(claim.receipt_id) as { file_id: string | null } | undefined;
      if (!receipt?.file_id) throw conflict("receipt_required", "attach the receipt before submitting this claim");
    }

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      if (body.status === "submitted") {
        db.prepare("UPDATE claims SET status = 'submitted', submitted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
      } else if (body.status === "paid") {
        db.prepare("UPDATE claims SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
      } else if (body.status === "rejected") {
        db.prepare("UPDATE claims SET status = 'rejected', rejected_reason = ?, updated_at = ? WHERE id = ?").run(
          body.rejectedReason ?? null,
          now,
          id
        );
      } else if (body.status === "cancelled") {
        db.prepare("UPDATE claims SET status = 'cancelled', updated_at = ? WHERE id = ?").run(now, id);
      } else if (body.status === "pending") {
        // rejected -> pending (re-open). The receipt must still be current: if it was edited
        // after rejection it went back to ready/needs_review with its claims cancelled, and
        // re-checking is the only path that can restore an amount for this receipt.
        const receipt = db.prepare("SELECT status FROM receipts WHERE id = ?").get(claim.receipt_id) as { status: string } | undefined;
        if (receipt && receipt.status !== "checked") {
          throw conflict(
            "receipt_recheck_required",
            `the receipt was edited since this claim was rejected; re-check receipt ${claim.receipt_id} first`
          );
        }
        const active = db
          .prepare(
            `SELECT id FROM claims WHERE receipt_id = ? AND channel = ? AND COALESCE(benefit_id,'') = COALESCE(?,'')
               AND status IN ('pending','submitted','paid') AND id <> ?`
          )
          .get(claim.receipt_id, claim.channel, claim.benefit_id, id) as { id: number } | undefined;
        if (active) throw conflict("claim_exists", `claim ${active.id} already covers this benefit for the receipt`);
        // Flip to pending first, then re-check inside the same transition: the recompute
        // updates this row's amount in place, and a failed check rolls the transition back.
        db.prepare("UPDATE claims SET status = 'pending', rejected_reason = NULL, updated_at = ? WHERE id = ?").run(now, id);
        checkReceipt(claim.receipt_id);
      }
    });
    tx();

    const updated = db.prepare("SELECT * FROM claims WHERE id = ?").get(id) as ClaimRow;
    const receipt = db
      .prepare("SELECT merchant_name, receipt_date FROM receipts WHERE id = ?")
      .get(updated.receipt_id) as { merchant_name: string | null; receipt_date: string | null } | undefined;
    res.json(rowApi(updated, receipt?.merchant_name ?? null, receipt?.receipt_date ?? null, null, null));
  })
);

// ---------------------------------------------------------------------------
// Tax relief records
// ---------------------------------------------------------------------------

export const taxReliefRouter = Router();

taxReliefRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const ya = Number(req.query.ya ?? 2026);
    if (!Number.isInteger(ya)) throw badRequest("bad_request", "ya must be an integer");
    const rows = db
      .prepare(
        `SELECT t.*, r.merchant_name
         FROM tax_relief_records t
         LEFT JOIN receipts r ON r.id = t.receipt_id
         WHERE t.user_id = ? AND t.ya = ? AND t.status <> 'cancelled'
         ORDER BY t.id DESC`
      )
      .all(currentUserId(), ya) as ( {
      id: number;
      ya: number;
      pool_code: string;
      item_code: string;
      member_id: number | null;
      amount_sen: number;
      status: string;
      merchant_name: string | null;
      receipt_id: number;
    } )[];
    res.json(
      rows.map((t) => ({
        id: t.id,
        ya: t.ya,
        poolCode: t.pool_code,
        itemCode: t.item_code,
        memberId: t.member_id,
        amountSen: t.amount_sen,
        status: t.status,
        merchantName: t.merchant_name,
        receiptId: t.receipt_id,
      }))
    );
  })
);

const reliefPatchSchema = z.object({ status: z.enum(["planned", "kept", "filed", "cancelled"]) });

const RELIEF_TRANSITIONS: Record<string, string[]> = {
  planned: ["kept", "cancelled"],
  kept: ["filed", "cancelled"],
  filed: ["cancelled"],
  cancelled: [],
};

taxReliefRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid record id");
    const body = reliefPatchSchema.parse(req.body ?? {});
    const record = db
      .prepare(
        `SELECT t.id, t.status, t.receipt_id, r.file_id, t.pool_code, t.item_code, t.ya
           FROM tax_relief_records t JOIN receipts r ON r.id = t.receipt_id
          WHERE t.id = ? AND t.user_id = ?`
      )
      .get(id, currentUserId()) as
      | { id: number; status: string; receipt_id: number; file_id: string | null; pool_code: string; item_code: string; ya: number }
      | undefined;
    if (!record) throw notFound("not_found", "tax relief record not found");
    if (!(RELIEF_TRANSITIONS[record.status] ?? []).includes(body.status)) {
      throw conflict("invalid_transition", `cannot move relief record from ${record.status} to ${body.status}`);
    }
    // A hand-added entry without its receipt file is only possible relief: it cannot be
    // committed (kept/filed), because that would lock an amount the shared limit was never
    // checked against. Attach the receipt first; the re-check on attach revalidates it.
    if ((body.status === "kept" || body.status === "filed") && !record.file_id) {
      throw conflict("receipt_required", "attach the receipt to this entry before keeping or filing its relief");
    }
    db.prepare("UPDATE tax_relief_records SET status = ?, updated_at = ? WHERE id = ?").run(
      body.status,
      new Date().toISOString(),
      id
    );
    const updated = db.prepare("SELECT * FROM tax_relief_records WHERE id = ?").get(id) as {
      id: number;
      ya: number;
      pool_code: string;
      item_code: string;
      member_id: number | null;
      amount_sen: number;
      status: string;
      receipt_id: number;
    };
    res.json({
      id: updated.id,
      ya: updated.ya,
      poolCode: updated.pool_code,
      itemCode: updated.item_code,
      memberId: updated.member_id,
      amountSen: updated.amount_sen,
      status: updated.status,
      receiptId: updated.receipt_id,
    });
  })
);
