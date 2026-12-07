/**
 * Bank / e-wallet CSV import (proposal 6.6): user uploads a file, maps columns
 * once, confirms rows; duplicates are flagged. No bank login — the user brings
 * the file. Imported rows become manual receipt entries with a spending category,
 * so they flow into the existing statement/budget/insight machinery.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { isRealDate } from "../lib/dates.js";
import { rmToSen } from "../lib/money.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, notFound, unprocessable } from "../lib/errors.js";

export const importRouter = Router();

export const SPENDING_CATEGORIES = [
  "food",
  "groceries",
  "transport",
  "medical",
  "housing",
  "utilities",
  "telco_internet",
  "shopping",
  "entertainment",
  "education",
  "family",
  "travel",
  "savings",
  "other",
] as const;
export type SpendingCategory = (typeof SPENDING_CATEGORIES)[number];

/** Suggest a category from the merchant/description text (code, not AI). */
export function suggestCategory(text: string): SpendingCategory {
  const t = text.toLowerCase();
  const RULES: [RegExp, SpendingCategory][] = [
    [/restaurant|kedai makan|mamak|cafe|coffee|starbucks|kfc|mcdonald|pizza|sushi|food/, "food"],
    [/grocer|supermarket|giant|tesco|lotus|aeon|mydin|pasar|butcher|wet market/, "groceries"],
    [/grab|taxi|petrol|shell|petronas|caltex|bhp|toll|lrt|mrt|kereta|fuel|parking/, "transport"],
    [/clinic|hospital|pharmacy|farmasi|dental|pergigian|doktor|medical|panel|kesihatan/, "medical"],
    [/sewa|rent|mortgage|rumah|housing|management fee/, "housing"],
    [/tnb|eletrik|electric|water|air|utility|bill.?gas/, "utilities"],
    [/maxis|celcom|digi|u mobile|unifi|time|internet|telco|mobile| broadband/, "telco_internet"],
    [/shopee|lazada|zara|hnm|uniqlo|padini|boutique|shopping|mall|apple store|decolyn/, "shopping"],
    [/cinema|netflix|spotify|spotify|game|steam|Disney|entertainment|gsc|tgv/, "entertainment"],
    [/university|universiti|college|sekolah|school|tuisyen|tuition|course|ukm|um|utm|upm/, "education"],
    [/tabungan|savings|asb|asn|epf|tabung haji|simpanan|sspn/, "savings"],
    [/hotel|flight|airasia|malaysia airlines|airbnb|travel|cuti|trip|tour/, "travel"],
  ];
  for (const [re, cat] of RULES) {
    if (re.test(t)) return cat;
  }
  return "other";
}

interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

function parseCsv(text: string): ParsedCsv {
  // Simple CSV parser handling quoted fields; enough for bank exports.
  const lines: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (field !== "" || row.length > 0) {
        row.push(field);
        lines.push(row);
        row = [];
        field = "";
      }
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    lines.push(row);
  }
  const headers = lines.shift() ?? [];
  return { headers: headers.map((h) => h.trim()), rows: lines };
}

const mapSchema = z.object({
  dateColumn: z.string().min(1),
  descriptionColumn: z.string().min(1),
  amountColumn: z.string().min(1),
  amountSign: z.enum(["positive_expenses", "negative_expenses"]).default("positive_expenses"),
});

// POST /api/import/csv — upload + column map → parsed preview rows (nothing stored yet).
importRouter.post(
  "/csv",
  asyncHandler(async (req, res) => {
    if (!req.body || typeof req.body.csv !== "string" || typeof req.body.fileName !== "string") {
      throw badRequest("bad_request", "send { fileName, csv, map: { dateColumn, descriptionColumn, amountColumn } }");
    }
    const map = mapSchema.parse(req.body.map ?? {});
    const { headers, rows } = parseCsv(req.body.csv);
    for (const col of [map.dateColumn, map.descriptionColumn, map.amountColumn]) {
      if (!headers.includes(col)) throw badRequest("column_not_found", `column '${col}' is not in the file (found: ${headers.join(", ")})`);
    }
    const idx = (name: string) => headers.indexOf(name);

    // Existing manual entries, to flag duplicates (same date + amount + similar description).
    const existing = db
      .prepare(
        `SELECT receipt_date, total_sen, merchant_name FROM receipts
          WHERE user_id = ? AND status <> 'failed' AND receipt_date IS NOT NULL`
      )
      .all(currentUserId()) as { receipt_date: string; total_sen: number; merchant_name: string | null }[];
    const existingKeys = new Set(existing.map((e) => `${e.receipt_date}|${e.total_sen}|${(e.merchant_name ?? "").toLowerCase().trim()}`));
    const ledger = db.prepare("SELECT date, amount_sen, note FROM transactions WHERE user_id = ? AND type = 'expense'").all(currentUserId()) as { date: string; amount_sen: number; note: string | null }[];
    for (const e of ledger) existingKeys.add(`${e.date}|${e.amount_sen}|${(e.note ?? "").toLowerCase().trim()}`);

    const preview = rows.slice(0, 500).map((cells, i) => {
      const date = cells[idx(map.dateColumn)]?.trim() ?? "";
      const desc = cells[idx(map.descriptionColumn)]?.trim() ?? "";
      let amountSen: number | null = null;
      const rawAmount = cells[idx(map.amountColumn)]?.trim() ?? "";
      if (rawAmount) {
        const negative = /^\(.*\)$/.test(rawAmount) || rawAmount.startsWith("-");
        try {
          amountSen = rmToSen(rawAmount.replace(/[()]/g, "").replace(/-/g, ""));
          if (negative) amountSen = -amountSen;
          if (map.amountSign === "negative_expenses") amountSen = -amountSen;
        } catch {
          amountSen = null;
        }
      }
      // Malaysian CSVs commonly use DD/MM/YYYY; normalise to YYYY-MM-DD.
      let iso: string | null = null;
      const dmy = date.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      const ymd = date.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
      if (dmy) {
        const d = dmy[1].padStart(2, "0");
        const m = dmy[2].padStart(2, "0");
        const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
        iso = `${y}-${m}-${d}`;
      } else if (ymd) {
        iso = `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
      } else if (date) {
        const parsed = new Date(date);
        if (!Number.isNaN(parsed.getTime())) iso = parsed.toISOString().slice(0, 10);
      }

      const duplicate = iso != null && amountSen != null && existingKeys.has(`${iso}|${amountSen}|${desc.toLowerCase().trim()}`);
      if (iso != null && amountSen != null) existingKeys.add(`${iso}|${amountSen}|${desc.toLowerCase().trim()}`);
      return {
        row: i + 1,
        date: iso && isRealDate(iso) ? iso : null,
        rawDate: date,
        description: desc,
        amountSen,
        category: suggestCategory(desc),
        duplicate,
        valid: iso != null && isRealDate(iso) && desc.length > 0 && amountSen != null && amountSen > 0,
      };
    });

    res.json({ fileName: req.body.fileName, headers, totalRows: rows.length, preview });
  })
);

const confirmSchema = z.object({
  fileName: z.string().min(1).max(200),
  /** Pay the rows from this account: they become transactions. Without it they stay account-less receipts. */
  accountId: z.number().int().positive().optional(),
  rows: z
    .array(
      z.object({
        date: z.string().refine(isRealDate),
        description: z.string().min(1).max(200),
        amountSen: z.number().int().positive(),
        category: z.string().min(1).max(60),
      })
    )
    .min(1)
    .max(500),
});

// POST /api/import/csv/confirm — create manual receipts from the picked rows.
importRouter.post(
  "/csv/confirm",
  asyncHandler(async (req, res) => {
    const body = confirmSchema.parse(req.body ?? {});
    const userId = currentUserId();
    if (body.accountId && !db.prepare("SELECT 1 FROM accounts WHERE id = ? AND user_id = ?").get(body.accountId, userId)) throw notFound("account_not_found", "account not found");
    const known = new Set((db.prepare("SELECT key FROM categories WHERE user_id = ? AND kind = 'expense'").all(userId) as { key: string }[]).map((c) => c.key));
    const categoryOf = (key: string) => (known.has(key) ? key : "other");
    const sameReceipt = db.prepare(`SELECT 1 FROM receipts WHERE user_id = ? AND receipt_date = ? AND total_sen = ?
      AND lower(trim(merchant_name)) = lower(trim(?)) AND status <> 'failed'`);
    const sameTx = db.prepare(`SELECT 1 FROM transactions WHERE user_id = ? AND type = 'expense' AND date = ? AND amount_sen = ?
      AND lower(trim(note)) = lower(trim(?))`);
    const alreadyRecorded = (r: { date: string; amountSen: number; description: string }) =>
      [sameReceipt, sameTx].some((q) => q.get(userId, r.date, r.amountSen, r.description) !== undefined);
    const inserted = db.transaction(() => {
      const batchInfo = db
        .prepare("INSERT INTO import_batches (user_id, source_name, rows_total, rows_imported, column_map) VALUES (?, ?, ?, ?, '[]')")
        .run(currentUserId(), body.fileName, body.rows.length, body.rows.length);
      const setImported = db.prepare("UPDATE import_batches SET rows_imported = ? WHERE id = ?");
      if (body.accountId) {
        const addTx = db.prepare("INSERT INTO transactions (user_id, type, date, amount_sen, account_id, category_key, note) VALUES (?, 'expense', ?, ?, ?, ?, ?)");
        let imported = 0;
        for (const r of body.rows) {
          if (alreadyRecorded(r)) continue;
          addTx.run(userId, r.date, r.amountSen, body.accountId, categoryOf(r.category), r.description);
          imported += 1;
        }
        setImported.run(imported, batchInfo.lastInsertRowid);
        return { batchId: Number(batchInfo.lastInsertRowid), imported };
      }
      const insert = db.prepare(
        `INSERT INTO receipts (user_id, status, extraction_source, merchant_name, receipt_date, total_sen, spending_category, stage, progress, overall_confidence)
         VALUES (?, 'needs_review', 'manual', ?, ?, ?, ?, 'Ready for review', 100, 1)`
      );
      let imported = 0;
      for (const r of body.rows) {
        if (alreadyRecorded(r)) continue;
        insert.run(userId, r.description, r.date, r.amountSen, categoryOf(r.category));
        imported += 1;
      }
      setImported.run(imported, batchInfo.lastInsertRowid);
      return { batchId: Number(batchInfo.lastInsertRowid), imported };
    })();
    res.status(201).json({ batchId: inserted.batchId, imported: inserted.imported });
  })
);
