import { Router } from "express";
import multer from "multer";
import path from "node:path";
import { mkdirSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { runCheck, invalidatePendingClaims, hasCommittedClaims } from "../services/check.js";
import { MockReceiptParser } from "../parsers/mockParser.js";
import { LlmReceiptParser } from "../parsers/llmParser.js";
import type { ParserInput, ReceiptParser } from "../parsers/index.js";
import { CATEGORIES, type ChannelResult, type GroupResult, type ItemRow, type ReceiptRow } from "../types.js";
import {
  rmToSen,
  senToRm,
  isValidIsoDate,
  isValidCategory,
  mainCategory,
  nonEmptyString,
  jsonError,
  validateItems,
} from "../util.js";

export const receiptsRouter = Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = process.env.JIMATKU_UPLOAD_DIR
  ? path.resolve(process.env.JIMATKU_UPLOAD_DIR)
  : path.resolve(__dirname, "../../data/uploads");
mkdirSync(uploadDir, { recursive: true });

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error("only image files are accepted"));
  },
});

const parser: ReceiptParser = process.env.RECEIPT_AI_API_KEY
  ? new LlmReceiptParser(process.env)
  : new MockReceiptParser();

const receiptToApi = (r: ReceiptRow) => ({
  id: `r_${String(r.id).padStart(3, "0")}`,
  merchant: r.merchant,
  amount: senToRm(r.amount_sen),
  date: r.receipt_date,
  category: r.category,
  patient: r.patient,
  image_id: r.image_path ? path.basename(r.image_path) : null,
  confidence: r.confidence,
  created_at: r.created_at,
});

const getReceipt = (idParam: string): ReceiptRow | undefined => {
  const id = Number(idParam.replace(/^r_/, ""));
  if (!Number.isInteger(id)) return undefined;
  return db.prepare("SELECT * FROM receipts WHERE id = ? AND user_id = ?").get(id, DEFAULT_USER_ID) as
    | ReceiptRow
    | undefined;
};

const familyMembers = (): string[] => {
  const profile = db
    .prepare("SELECT family_members FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { family_members: string };
  return JSON.parse(profile.family_members) as string[];
};

const itemRows = (receiptId: number): ItemRow[] =>
  db
    .prepare("SELECT description, amount_sen, category, confidence FROM receipt_items WHERE receipt_id = ? ORDER BY position, id")
    .all(receiptId) as ItemRow[];

/** A receipt with its line items, and a warning when they don't add up to the printed total. */
const receiptDetail = (r: ReceiptRow) => {
  const items = itemRows(r.id);
  const itemsTotal = items.reduce((s, i) => s + i.amount_sen, 0);
  const warnings =
    itemsTotal === r.amount_sen
      ? []
      : [`line items add up to RM${senToRm(itemsTotal).toFixed(2)} but the receipt total is RM${senToRm(r.amount_sen).toFixed(2)}`];
  return {
    ...receiptToApi(r),
    items: items.map((i) => ({ description: i.description, amount: senToRm(i.amount_sen), category: i.category, confidence: i.confidence })),
    warnings,
  };
};

const insertItems = (receiptId: number, items: ItemRow[]) => {
  const insert = db.prepare(
    "INSERT INTO receipt_items (receipt_id, position, description, amount_sen, category, confidence) VALUES (?, ?, ?, ?, ?, ?)"
  );
  items.forEach((i, position) => insert.run(receiptId, position, i.description, i.amount_sen, i.category, i.confidence));
};

const resultToApi = (r: ChannelResult) => ({
  channel: r.channel,
  status: r.status,
  amount: senToRm(r.amount_sen),
  remaining: r.remaining_sen === null ? null : senToRm(r.remaining_sen),
  reason: r.reason,
  deadline: r.deadline,
});

const groupToApi = (g: GroupResult) => ({
  category: g.category,
  amount: senToRm(g.amount_sen),
  out_of_pocket: senToRm(g.out_of_pocket_sen),
  results: g.results.map(resultToApi),
});

function savedCheck(receiptId: number) {
  const row = db
    .prepare("SELECT out_of_pocket_sen, results_json FROM receipt_checks WHERE receipt_id = ?")
    .get(receiptId) as { out_of_pocket_sen: number; results_json: string } | undefined;
  if (!row) return undefined;
  // Cards saved before schema v4 have no groups.
  const parsed = JSON.parse(row.results_json) as {
    out_of_pocket_is_estimate: boolean;
    results: ChannelResult[];
    groups?: GroupResult[];
  };
  return {
    out_of_pocket: senToRm(row.out_of_pocket_sen),
    out_of_pocket_is_estimate: parsed.out_of_pocket_is_estimate,
    results: parsed.results.map(resultToApi),
    groups: (parsed.groups ?? []).map(groupToApi),
  };
}

// 5 ⭐ POST /api/receipts — upload and parse a receipt
receiptsRouter.post("/", (req, res) => {
  upload.single("image")(req, res, async (err) => {
    if (err) {
      jsonError(res, err.message, 400);
      return;
    }
    const file = req.file;
    try {
      const patient = nonEmptyString(req.body?.patient, 100);
      if (!patient) {
        if (file) rmSync(file.path, { force: true });
        jsonError(res, "patient (who the treatment was for) is required", 400);
        return;
      }

      // Patient must be a known profile member (single seeded user v1).
      if (!familyMembers().includes(patient)) {
        if (file) rmSync(file.path, { force: true });
        jsonError(res, `patient "${patient}" is not a profile member`, 400);
        return;
      }

      if (!file) {
        jsonError(res, "image file is required", 400);
        return;
      }

      let parsed;
      try {
        const imageBytes = await readFile(file.path);
        const input: ParserInput = {
          imageBytes,
          originalFilename: file.originalname,
          mimetype: file.mimetype,
        };
        parsed = await parser.parse(input);
      } catch (e) {
        rmSync(file.path, { force: true });
        jsonError(res, `receipt could not be read: ${(e as Error).message}`, 422);
        return;
      }

      const receiptId = db.transaction(() => {
        const info = db
          .prepare(
            "INSERT INTO receipts (user_id, merchant, amount_sen, receipt_date, category, patient, image_path, image_mimetype, confidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
          )
          .run(
            DEFAULT_USER_ID,
            parsed.merchant,
            rmToSen(parsed.amount),
            parsed.date,
            parsed.category,
            patient,
            file.path,
            file.mimetype,
            parsed.confidence
          );
        insertItems(Number(info.lastInsertRowid), parsed.items);
        return info.lastInsertRowid;
      })();

      const receipt = getReceipt(String(receiptId))!;
      // A fresh receipt is not auto-checked: the client reviews the extraction first.
      const lowest = Math.min(parsed.confidence, ...parsed.items.map((i) => i.confidence ?? 0));
      res.status(201).json({ ...receiptDetail(receipt), needs_review: lowest < 0.9 });
    } catch (e) {
      // Full-operation catch: DB/conversion failures must clean the file and
      // return JSON (Express 4 does not handle rejected async callbacks).
      if (file) rmSync(file.path, { force: true });
      jsonError(res, `upload failed: ${(e as Error).message}`, 500);
    }
  });
});

// 6 ⭐ GET /api/receipts — history
receiptsRouter.get("/", (_req, res) => {
  const rows = db
    .prepare("SELECT * FROM receipts WHERE user_id = ? ORDER BY id DESC")
    .all(DEFAULT_USER_ID) as ReceiptRow[];
  res.json(rows.map(receiptToApi));
});

// 7 ⭐ GET /api/receipts/:id — one receipt with saved results
receiptsRouter.get("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    jsonError(res, "receipt not found", 404);
    return;
  }
  const claims = db
    .prepare("SELECT channel, status, amount_sen FROM claims WHERE receipt_id = ? AND is_active = 1")
    .all(receipt.id)
    .map((c) => {
      const row = c as { channel: string; status: string; amount_sen: number };
      return { channel: row.channel, status: row.status, amount: senToRm(row.amount_sen) };
    });
  res.json({ ...receiptDetail(receipt), claims, check: savedCheck(receipt.id) ?? null });
});

// GET /api/receipts/:id/image — the receipt photo, for the confirm screen and history
receiptsRouter.get("/:id/image", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt?.image_path) {
    jsonError(res, "receipt image not found", 404);
    return;
  }
  res.type(receipt.image_mimetype ?? "application/octet-stream").sendFile(receipt.image_path, (err) => {
    if (err && !res.headersSent) jsonError(res, "receipt image not found", 404);
  });
});

// PUT /api/receipts/:id/items — replace the line items (the confirm screen's edit)
receiptsRouter.put("/:id/items", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    jsonError(res, "receipt not found", 404);
    return;
  }
  const { items, problems } = validateItems((req.body ?? {}).items, 1); // edited by a person
  if (problems.length > 0) {
    jsonError(res, problems.join("; "), 400);
    return;
  }
  if (hasCommittedClaims(receipt.id)) {
    jsonError(res, "receipt has submitted or paid claims; its line items cannot be edited", 409);
    return;
  }
  db.transaction(() => {
    db.prepare("DELETE FROM receipt_items WHERE receipt_id = ?").run(receipt.id);
    insertItems(receipt.id, items);
    db.prepare("UPDATE receipts SET category = ?, confidence = 1 WHERE id = ?").run(mainCategory(items), receipt.id);
    invalidatePendingClaims(receipt.id);
  })();
  res.json(receiptDetail(getReceipt(req.params.id)!));
});

// 8 ⭐ PATCH /api/receipts/:id — correct misread details
receiptsRouter.patch("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    jsonError(res, "receipt not found", 404);
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const { merchant, amount, category, patient, date } = body;

  let amountSen: number;
  try {
    amountSen = amount === undefined ? receipt.amount_sen : rmToSen(amount);
  } catch (e) {
    jsonError(res, (e as Error).message, 400);
    return;
  }
  if (merchant !== undefined && !nonEmptyString(merchant, 200)) {
    jsonError(res, "merchant must be a non-empty string", 400);
    return;
  }
  if (category !== undefined && !isValidCategory(category)) {
    jsonError(res, `category must be ${CATEGORIES.join("|")}`, 400);
    return;
  }
  // A one-line receipt is edited through its single line; a multi-line one
  // through PUT /items (amount here then corrects only the printed total).
  const items = itemRows(receipt.id);
  // Re-sending the current category is not a change (edit forms send every field).
  if (category !== undefined && category !== receipt.category && items.length > 1) {
    jsonError(res, "receipt has several line items; change their categories with PUT /api/receipts/:id/items", 409);
    return;
  }
  if (patient !== undefined && !nonEmptyString(patient, 100)) {
    jsonError(res, "patient must be a non-empty string", 400);
    return;
  }
  // Patient is eligibility-sensitive: same membership rule as upload.
  if (patient !== undefined && !familyMembers().includes(nonEmptyString(patient, 100)!)) {
    jsonError(res, `patient "${patient}" is not a profile member`, 400);
    return;
  }
  if (date !== undefined && !isValidIsoDate(date)) {
    jsonError(res, "date must be a valid YYYY-MM-DD calendar date", 400);
    return;
  }

  // Financial or eligibility-sensitive edits are blocked once claims are
  // submitted/paid: committed history stays truthful.
  const financialEdit =
    amount !== undefined || category !== undefined || date !== undefined || patient !== undefined;
  if (financialEdit && hasCommittedClaims(receipt.id)) {
    jsonError(
      res,
      "receipt has submitted or paid claims; amount/category/date/patient cannot be edited",
      409
    );
    return;
  }

  // Confidence tracks only the fields actually confirmed by a human edit.
  const editedFields = [merchant, amount, category, patient, date].filter((f) => f !== undefined).length;
  const newConfidence = editedFields > 0 ? 1 : receipt.confidence;

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE receipts SET merchant = ?, amount_sen = ?, category = ?, patient = ?, receipt_date = ?, confidence = ? WHERE id = ?"
    ).run(
      typeof merchant === "string" ? merchant.trim() : receipt.merchant,
      amountSen,
      typeof category === "string" ? category : receipt.category,
      typeof patient === "string" ? patient : receipt.patient,
      date !== undefined ? date : receipt.receipt_date,
      newConfidence,
      receipt.id
    );
    if (items.length === 1 && (amount !== undefined || category !== undefined)) {
      db.prepare(
        "UPDATE receipt_items SET amount_sen = ?, category = ?, confidence = 1 WHERE receipt_id = ?"
      ).run(amountSen, typeof category === "string" ? category : items[0].category, receipt.id);
    }
    // Corrected values invalidate pending reservations AND the saved result
    // card (history must not present stale results as current).
    if (financialEdit) invalidatePendingClaims(receipt.id);
  });
  tx();

  res.json(receiptDetail(getReceipt(req.params.id)!));
});

// 9 DELETE /api/receipts/:id
receiptsRouter.delete("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    jsonError(res, "receipt not found", 404);
    return;
  }
  if (hasCommittedClaims(receipt.id)) {
    jsonError(res, "receipt has submitted or paid claims and cannot be deleted", 409);
    return;
  }
  const remove = db.transaction(() => {
    db.prepare("DELETE FROM receipts WHERE id = ?").run(receipt.id);
  });
  remove();
  if (receipt.image_path) rmSync(receipt.image_path, { force: true });
  res.json({ deleted: true });
});

// 10 ⭐ POST /api/receipts/:id/check — run all three checks
receiptsRouter.post("/:id/check", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    jsonError(res, "receipt not found", 404);
    return;
  }
  try {
    const result = runCheck(receipt);
    res.json({
      receipt_id: result.receipt_id,
      out_of_pocket: senToRm(result.out_of_pocket_sen),
      out_of_pocket_is_estimate: result.out_of_pocket_is_estimate,
      results: result.results.map(resultToApi),
      groups: result.groups.map(groupToApi),
    });
  } catch (e) {
    jsonError(res, (e as Error).message, 409);
  }
});
