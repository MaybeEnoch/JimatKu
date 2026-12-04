import { Router } from "express";
import { db } from "../db/index.js";

export const claimsRouter = Router();

interface ClaimWithReceipt {
  id: number;
  receipt_id: number;
  channel: string;
  status: string;
  amount: number;
  merchant: string | null;
  category: string | null;
  receipt_date: string | null;
}

// 11 GET /api/claims — claims still to submit (plus history for context)
claimsRouter.get("/", (req, res) => {
  const showAll = req.query.all === "1";
  const rows = (showAll
    ? db
        .prepare(
          `SELECT c.*, r.merchant, r.category, r.receipt_date FROM claims c
           LEFT JOIN receipts r ON r.id = c.receipt_id
           ORDER BY c.id DESC`
        )
        .all()
    : db
        .prepare(
          `SELECT c.*, r.merchant, r.category, r.receipt_date FROM claims c
           LEFT JOIN receipts r ON r.id = c.receipt_id
           WHERE c.status = 'pending'
           ORDER BY c.id DESC`
        )
        .all()) as ClaimWithReceipt[];

  res.json(
    rows.map((c) => ({
      id: `c_${String(c.id).padStart(3, "0")}`,
      receipt_id: `r_${String(c.receipt_id).padStart(3, "0")}`,
      channel: c.channel,
      status: c.status,
      amount: c.amount,
      merchant: c.merchant,
      category: c.category,
      receipt_date: c.receipt_date,
    }))
  );
});

// 12 ⭐ PATCH /api/claims/:id — mark a claim submitted or paid
claimsRouter.patch("/:id", (req, res) => {
  const id = Number(req.params.id.replace(/^c_/, ""));
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "invalid claim id" });
    return;
  }
  const status = req.body?.status;
  if (!["pending", "submitted", "paid", "rejected"].includes(status)) {
    res.status(400).json({ error: "status must be pending|submitted|paid|rejected" });
    return;
  }

  const claim = db.prepare("SELECT * FROM claims WHERE id = ?").get(id) as
    | { id: number; receipt_id: number; channel: string; status: string; amount: number }
    | undefined;
  if (!claim) {
    res.status(404).json({ error: "claim not found" });
    return;
  }

  db.prepare("UPDATE claims SET status = ? WHERE id = ?").run(status, id);
  res.json({
    id: `c_${String(id).padStart(3, "0")}`,
    receipt_id: `r_${String(claim.receipt_id).padStart(3, "0")}`,
    channel: claim.channel,
    status,
    amount: claim.amount,
  });
});
