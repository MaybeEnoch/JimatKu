import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { senToRm, jsonError } from "../util.js";
import { CLAIM_TRANSITIONS, type ClaimStatus } from "../types.js";

export const claimsRouter = Router();

interface ClaimWithReceipt {
  id: number;
  receipt_id: number;
  channel: string;
  status: string;
  amount_sen: number;
  is_active: number;
  category: string | null;
  merchant: string | null;
  receipt_date: string | null;
  user_id: number | null;
}

const toApi = (c: ClaimWithReceipt, includeInactive = false) => ({
  id: `c_${String(c.id).padStart(3, "0")}`,
  receipt_id: `r_${String(c.receipt_id).padStart(3, "0")}`,
  channel: c.channel,
  status: c.status,
  amount: senToRm(c.amount_sen),
  merchant: c.merchant,
  category: c.category,
  receipt_date: c.receipt_date,
  ...(includeInactive ? { is_active: c.is_active === 1 } : {}),
});

/**
 * 11 GET /api/claims — active claims by default (pending/submitted/paid).
 * `?history=1` returns every row including rejected and superseded (inactive)
 * rows with `is_active` metadata, for the dashboard's full-history view.
 * Rejected/superseded rows never count toward usage totals.
 */
claimsRouter.get("/", (req, res) => {
  const history = req.query.history === "1";
  const rows = (
    history
      ? db
          .prepare(
            `SELECT c.*, r.merchant, r.receipt_date, r.user_id FROM claims c
             LEFT JOIN receipts r ON r.id = c.receipt_id
             WHERE r.user_id = ?
             ORDER BY c.is_active DESC, c.id DESC`
          )
          .all(DEFAULT_USER_ID)
      : db
          .prepare(
            `SELECT c.*, r.merchant, r.receipt_date, r.user_id FROM claims c
             LEFT JOIN receipts r ON r.id = c.receipt_id
             WHERE c.is_active = 1 AND r.user_id = ?
             ORDER BY c.id DESC`
          )
          .all(DEFAULT_USER_ID)
  ) as ClaimWithReceipt[];
  res.json(rows.map((c) => toApi(c, history)));
});

// 12 ⭐ PATCH /api/claims/:id — enforced lifecycle + obsolete-row guard
claimsRouter.patch("/:id", (req, res) => {
  const id = Number(String(req.params.id).replace(/^c_/, ""));
  if (!Number.isInteger(id)) {
    jsonError(res, "invalid claim id", 400);
    return;
  }
  const status = req.body?.status as ClaimStatus | undefined;
  if (!status || !["pending", "submitted", "paid", "rejected"].includes(status)) {
    jsonError(res, "status must be pending|submitted|paid|rejected", 400);
    return;
  }

  const claim = db
    .prepare(
      `SELECT c.id, c.receipt_id, c.channel, c.category, c.status, c.amount_sen, c.is_active, r.user_id, r.amount_sen AS receipt_amount_sen
       FROM claims c JOIN receipts r ON r.id = c.receipt_id WHERE c.id = ?`
    )
    .get(id) as
    | (Omit<ClaimWithReceipt, "merchant" | "receipt_date"> & {
        receipt_amount_sen: number;
      })
    | undefined;
  if (!claim || claim.user_id !== DEFAULT_USER_ID) {
    jsonError(res, "claim not found", 404);
    return;
  }

  // Obsolete-row guard: an inactive (superseded or rejected) claim is history.
  // A rejected row may only be retried when it is still the receipt/channel's
  // active row (rejected → pending transition); a superseded row must never
  // be revived — its replacement carries the current allocation.
  if (!claim.is_active) {
    jsonError(res, "claim is superseded history and cannot be modified", 409);
    return;
  }

  const allowed = CLAIM_TRANSITIONS[claim.status as ClaimStatus] ?? [];
  if (!allowed.includes(status)) {
    jsonError(res, `cannot move a ${claim.status} claim to ${status}`, 409);
    return;
  }

  // Guard against committing an obsolete pending claim: its amount must not
  // exceed the receipt, and no newer active row for the same channel may
  // exist (rechecks update pending rows in place, so a differing row means
  // this one was superseded).
  if (status === "submitted" || status === "paid") {
    const tx = db.transaction(() => {
      if (claim.amount_sen > claim.receipt_amount_sen) {
        throw new Error("obsolete amount: claim exceeds the current receipt total");
      }
      const newer = db
        .prepare(
          "SELECT id FROM claims WHERE receipt_id = ? AND channel = ? AND category = ? AND is_active = 1 AND id > ?"
        )
        .get(claim.receipt_id, claim.channel, claim.category, claim.id);
      if (newer) {
        throw new Error("claim was superseded by a newer check");
      }
      db.prepare(
        "UPDATE claims SET status = ?, is_active = 1, updated_at = datetime('now') WHERE id = ?"
      ).run(status, id);
    });
    try {
      tx();
    } catch (e) {
      jsonError(res, (e as Error).message, 409);
      return;
    }
  } else {
    // pending (rejected → pending retry) or rejected (deactivates)
    const tx = db.transaction(() => {
      db.prepare(
        "UPDATE claims SET status = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(status, status === "rejected" ? 0 : 1, id);
    });
    tx();
  }

  res.json({
    id: `c_${String(id).padStart(3, "0")}`,
    receipt_id: `r_${String(claim.receipt_id).padStart(3, "0")}`,
    channel: claim.channel,
    status,
    amount: senToRm(claim.amount_sen),
  });
});
