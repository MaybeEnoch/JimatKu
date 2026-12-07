/**
 * Claim packs (报账, proposal 6.5): pick a date range, tick receipts, get a printable
 * page (HTML) and CSV. Status Draft → Submitted → Paid. Marking a pack Paid also marks
 * its company claims paid, while preserving relief on the employee-borne remainder.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, notFound } from "../lib/errors.js";

export const claimPacksRouter = Router();

interface PackRow {
  id: number;
  title: string;
  status: "draft" | "submitted" | "paid";
  from_date: string | null;
  to_date: string | null;
  note: string | null;
  created_at: string;
}

interface PackReceiptRow {
  id: number;
  merchant_name: string | null;
  receipt_date: string | null;
  total_sen: number;
  document_type: string | null;
  file_id: string | null;
  mime: string | null;
  claim_sen: number;
}

const packApi = (p: PackRow, receipts: PackReceiptRow[]) => ({
  id: p.id,
  title: p.title,
  status: p.status,
  fromDate: p.from_date,
  toDate: p.to_date,
  note: p.note,
  createdAt: p.created_at,
  totalSen: receipts.reduce((s, r) => s + r.claim_sen, 0),
  receiptsCount: receipts.length,
  receipts: receipts.map((r) => ({
    id: r.id,
    merchantName: r.merchant_name,
    date: r.receipt_date,
    totalSen: r.total_sen,
    claimSen: r.claim_sen,
    documentType: r.document_type,
    fileUrl: r.file_id ? `/api/files/${r.file_id}` : null,
  })),
});

function getPack(id: number): PackRow | undefined {
  return db.prepare("SELECT * FROM claim_packs WHERE id = ? AND user_id = ?").get(id, currentUserId()) as PackRow | undefined;
}

function packReceipts(packId: number): PackReceiptRow[] {
  return db
    .prepare(
      `SELECT r.id, r.merchant_name, r.receipt_date, r.total_sen, r.document_type, r.file_id, f.mime,
              COALESCE((SELECT SUM(c.amount_sen) FROM claims c WHERE c.receipt_id = r.id AND c.channel = 'company' AND c.status IN ('pending','submitted','paid')), 0) AS claim_sen
         FROM claim_pack_items cpi JOIN receipts r ON r.id = cpi.receipt_id LEFT JOIN files f ON f.id = r.file_id
        WHERE cpi.pack_id = ? ORDER BY r.receipt_date`
    )
    .all(packId) as PackReceiptRow[];
}

// GET /api/claim-packs — all packs.
claimPacksRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const packs = db
      .prepare("SELECT * FROM claim_packs WHERE user_id = ? ORDER BY id DESC")
      .all(currentUserId()) as PackRow[];
    res.json({ packs: packs.map((p) => packApi(p, packReceipts(p.id))) });
  })
);

const createSchema = z.object({
  title: z.string().min(1).max(120),
  receiptIds: z.array(z.number().int().positive()).min(1).max(200),
  note: z.string().max(500).optional(),
});

// POST /api/claim-packs — create a draft pack from picked receipts.
claimPacksRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = createSchema.parse(req.body ?? {});
    // Receipts must exist, belong to this user, and have dates for the range.
    const placeholders = body.receiptIds.map(() => "?").join(",");
    const receipts = db
      .prepare(`SELECT id, receipt_date FROM receipts WHERE user_id = ? AND id IN (${placeholders})`)
      .all(currentUserId(), ...body.receiptIds) as { id: number; receipt_date: string | null }[];
    if (receipts.length !== body.receiptIds.length) throw badRequest("receipt_not_found", "one or more receipts do not exist");
    for (const receipt of receipts) validateReceipt(receipt.id);
    const dates = receipts.map((r) => r.receipt_date).filter((d): d is string => d != null).sort();
    const fromDate = dates[0] ?? null;
    const toDate = dates[dates.length - 1] ?? null;

    const pack = db.transaction(() => {
      const info = db
        .prepare("INSERT INTO claim_packs (user_id, title, from_date, to_date, note) VALUES (?, ?, ?, ?, ?)")
        .run(currentUserId(), body.title, fromDate, toDate, body.note ?? null);
      const insertItem = db.prepare("INSERT INTO claim_pack_items (pack_id, receipt_id) VALUES (?, ?)");
      for (const id of body.receiptIds) insertItem.run(info.lastInsertRowid, id);
      return info.lastInsertRowid as number;
    })();
    res.status(201).json({ pack: packApi(getPack(pack)!, packReceipts(pack)) });
  })
);

const statusSchema = z.object({
  status: z.enum(["draft", "submitted", "paid"]),
});

// PATCH /api/claim-packs/:id — move the status. Paid also marks company claims paid (R3).
claimPacksRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid pack id");
    const pack = getPack(id);
    if (!pack) throw notFound("not_found", "claim pack not found");
    const body = statusSchema.parse(req.body ?? {});

    if (body.status === pack.status) { res.json({ pack: packApi(pack, packReceipts(id)) }); return; }
    const next = pack.status === "draft" ? "submitted" : pack.status === "submitted" ? "paid" : null;
    if (body.status !== next) throw badRequest("invalid_transition", `cannot move pack from ${pack.status} to ${body.status}`);
    db.transaction(() => {
      if (body.status === "submitted") {
        for (const receipt of packReceipts(id)) validateReceipt(receipt.id, id);
        db.prepare(`UPDATE claims SET status = 'submitted', submitted_at = ?, updated_at = datetime('now')
          WHERE channel = 'company' AND status = 'pending' AND receipt_id IN
          (SELECT receipt_id FROM claim_pack_items WHERE pack_id = ?)`).run(today(), id);
      }
      if (body.status === "paid") {
        // Mark the associated company
        // claims paid and keep the pack and claim statuses consistent.
        const receipts = packReceipts(id);
        const markPaid = db.prepare(
          `UPDATE claims SET status = 'paid', paid_at = ?, updated_at = datetime('now')
            WHERE receipt_id = ? AND channel = 'company' AND status = 'submitted'`
        );
        for (const r of receipts) markPaid.run(today(), r.id);
      }

      db.prepare("UPDATE claim_packs SET status = ?, updated_at = datetime('now') WHERE id = ?").run(body.status, id);
    })();
    res.json({ pack: packApi(getPack(id)!, packReceipts(id)) });
  })
);

claimPacksRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid pack id");
    const pack = getPack(id);
    if (!pack) throw notFound("not_found", "claim pack not found");
    if (pack.status !== "draft") throw badRequest("pack_locked", "only draft packs can be deleted");
    db.prepare("DELETE FROM claim_packs WHERE id = ?").run(id);
    res.json({ status: "ok" });
  })
);

// GET /api/claim-packs/:id/export?format=csv|html — printable page or CSV.
claimPacksRouter.get(
  "/:id/export",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid pack id");
    const pack = getPack(id);
    if (!pack) throw notFound("not_found", "claim pack not found");
    const receipts = packReceipts(id);
    const format = z.enum(["csv", "html"]).default("html").parse((req.query.format as string | undefined) ?? "html");

    if (format === "csv") {
      const rows = [
        "date,merchant,category,receipt_total_rm,claim_rm",
        ...receipts.map((r) =>
          [
            r.receipt_date ?? "",
            csv(r.merchant_name ?? ""),
            csv(r.document_type ?? "receipt"),
            (r.total_sen / 100).toFixed(2),
            (r.claim_sen / 100).toFixed(2),
          ].join(",")
        ),
      ].join("\r\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="claim-pack-${id}.csv"`);
      res.send(rows);
      return;
    }

    // Print-friendly HTML (own layout, printable via the browser's Save-as-PDF).
    const total = receipts.reduce((s, r) => s + r.claim_sen, 0);
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Claim pack — ${escapeHtml(pack.title)}</title>
<style>
  body { font-family: system-ui, sans-serif; color: #1c1917; max-width: 640px; margin: 24px auto; padding: 0 16px; }
  h1 { font-size: 20px; } h2 { font-size: 15px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e7e5e4; font-size: 14px; }
  th { font-size: 11px; text-transform: uppercase; color: #78716c; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .total { font-weight: 700; font-size: 16px; text-align: right; margin-top: 8px; }
  .note { color: #78716c; font-size: 13px; }
  img.receipt { width: 100%; border: 1px solid #e7e5e4; border-radius: 8px; margin: 8px 0 24px; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; font-size: 12px; font-weight: 700; }
  @media print { .no-print { display: none; } }
</style></head><body>
<h1>Claim pack — ${escapeHtml(pack.title)} <span class="badge">${pack.status}</span></h1>
<p class="note">${pack.from_date ?? ""} → ${pack.to_date ?? ""}${pack.note ? " · " + escapeHtml(pack.note) : ""}</p>
<h2>Summary</h2>
<table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th class="num">Receipt total</th><th class="num">Company claim</th></tr></thead><tbody>
${receipts
  .map(
    (r) =>
      `<tr><td>${r.receipt_date ?? ""}</td><td>${escapeHtml(r.merchant_name ?? "")}</td><td>${escapeHtml(r.document_type ?? "receipt")}</td><td class="num">RM ${(r.total_sen / 100).toFixed(2)}</td><td class="num">RM ${(r.claim_sen / 100).toFixed(2)}</td></tr>`
  )
  .join("\n")}
</tbody></table>
<p class="total">Total to claim: RM ${(total / 100).toFixed(2)}</p>
${receipts.some((r) => r.file_id) ? "<h2>Receipts</h2>" : ""}
${receipts
  .filter((r) => r.file_id)
  .map((r) => `<p class="note">${escapeHtml(r.merchant_name ?? "Receipt")} · ${r.receipt_date ?? ""}</p>${r.mime === "application/pdf" ? `<a href="/api/files/${r.file_id}">Open original PDF receipt (print separately)</a>` : `<img class="receipt" src="/api/files/${r.file_id}" alt="receipt">`}`)
  .join("\n")}
<p class="no-print note">Practice list, not MyTax. Estimate only, not tax advice.</p>
</body></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
  })
);

function csv(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function escapeHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function validateReceipt(receiptId: number, packId = -1): void {
  const receipt = db.prepare("SELECT status, file_id FROM receipts WHERE id = ? AND user_id = ?").get(receiptId, currentUserId()) as { status: string; file_id: string | null } | undefined;
  const claims = db.prepare("SELECT status, amount_sen FROM claims WHERE receipt_id = ? AND channel = 'company' AND status IN ('pending','submitted','paid')").all(receiptId) as { status: string; amount_sen: number }[];
  if (!receipt?.file_id || receipt.status !== "checked" || !claims.length || claims.some(c => c.status !== "pending" || c.amount_sen <= 0))
    throw badRequest("claim_not_ready", "select checked receipts with attached evidence and pending company claims");
  if (db.prepare("SELECT pack_id FROM claim_pack_items WHERE receipt_id = ? AND pack_id <> ?").get(receiptId, packId))
    throw badRequest("already_packed", "this receipt already belongs to a claim pack");
}
