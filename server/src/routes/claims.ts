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
  merchant: string | null;
  category: string | null;
  receipt_date: string | null;
  user_id: number | null;
}

const toApi = (c: ClaimWithReceipt) => ({
  id: `c_${String(c.id).padStart(3, "0")}`,
  receipt_id: `r_${String(c.receipt_id).padStart(3, "0")}`,
  channel: c.channel,
  status: c.status,
  amount: senToRm(c.amount_sen),
  merchant: c.merchant,
  category: c.category,
  receipt_date: c.receipt_date,
});

// 11 GET /api/claims — pending by default; ?all=1 includes submitted/paid/rejected
claimsRouter.get("/", (req, res) => {
  const showAll = req.query.all === "1";
  const rows = (
    showAll
      ? db
          .prepare(
            `SELECT c.*, r.merchant, r.category, r.receipt_date, r.user_id FROM claims c
             LEFT JOIN receipts r ON r.id = c.receipt_id
             WHERE c.is_active = 1 AND r.user_id = ?
             ORDER BY c.id DESC`
          )
          .all(DEFAULT_USER_ID)
      : db
          .prepare(
            `SELECT c.*, r.merchant, r.category, r.receipt_date, r.user_id FROM claims c
             LEFT JOIN receipts r ON r.id = c.receipt_id
             WHERE c.is_active = 1 AND c.status = 'pending' AND r.user_id = ?
             ORDER BY c.id DESC`
          )
          .all(DEFAULT_USER_ID)
  ) as ClaimWithReceipt[];
  res.json(rows.map(toApi));
});

// 12 ⭐ PATCH /api/claims/:id — status transitions with an enforced lifecycle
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
      `SELECT c.id, c.receipt_id, c.channel, c.status, c.amount_sen, r.user_id
       FROM claims c JOIN receipts r ON r.id = c.receipt_id WHERE c.id = ?`
    )
    .get(id) as (Omit<ClaimWithReceipt, "merchant" | "category" | "receipt_date"> & { user_id: number }) | undefined;
  if (!claim || claim.user_id !== DEFAULT_USER_ID) {
    jsonError(res, "claim not found", 404);
    return;
  }

  const allowed = CLAIM_TRANSITIONS[claim.status as ClaimStatus] ?? [];
  if (!allowed.includes(status)) {
    jsonError(res, `cannot move a ${claim.status} claim to ${status}`, 409);
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE claims SET status = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(status, status === "rejected" ? 0 : 1, id);
  });
  tx();

  res.json({
    id: `c_${String(id).padStart(3, "0")}`,
    receipt_id: `r_${String(claim.receipt_id).padStart(3, "0")}`,
    channel: claim.channel,
    status,
    amount: senToRm(claim.amount_sen),
  });
});
