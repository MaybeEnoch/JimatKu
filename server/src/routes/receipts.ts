import { Router } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { checkCompany, checkInsurance, checkTax } from "../rules/index.js";
import { MockReceiptParser } from "../parsers/mockParser.js";
import { LlmReceiptParser } from "../parsers/llmParser.js";
import type { ReceiptParser } from "../parsers/index.js";
import type { ReceiptRow } from "../types.js";

export const receiptsRouter = Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(__dirname, "../../data/uploads");
mkdirSync(uploadDir, { recursive: true });

const upload = multer({ dest: uploadDir });

const parser: ReceiptParser = process.env.RECEIPT_AI_API_KEY
  ? new LlmReceiptParser(process.env)
  : new MockReceiptParser();

const receiptToApi = (r: ReceiptRow) => ({
  id: `r_${String(r.id).padStart(3, "0")}`,
  merchant: r.merchant,
  amount: r.amount,
  date: r.receipt_date,
  category: r.category,
  patient: r.patient,
  image_path: r.image_path,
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

/** Usage per category from claims that are pending, submitted or paid. */
function priorUsage(userId: number) {
  const company: Record<string, number> = {};
  const insurance: Record<string, number> = {};
  const tax: Record<string, number> = {};
  const rows = db
    .prepare(
      `SELECT c.channel, r.category, c.amount FROM claims c
       JOIN receipts r ON r.id = c.receipt_id
       WHERE r.user_id = ? AND c.status IN ('pending','submitted','paid')`
    )
    .all(userId) as { channel: string; category: string; amount: number }[];
  for (const row of rows) {
    const target = row.channel === "company" ? company : row.channel === "insurance" ? insurance : tax;
    target[row.category] = (target[row.category] ?? 0) + row.amount;
  }
  return { company, insurance, tax };
}

// 5 ⭐ POST /api/receipts — upload and parse a receipt
receiptsRouter.post("/", upload.single("image"), async (req, res) => {
  const patient = typeof req.body.patient === "string" && req.body.patient.trim() ? req.body.patient.trim() : "";
  if (!req.file) {
    res.status(400).json({ error: "image file is required" });
    return;
  }
  if (!patient) {
    res.status(400).json({ error: "patient (who the treatment was for) is required" });
    return;
  }

  let parsed;
  try {
    parsed = await parser.parse(req.file.originalname);
  } catch (err) {
    res.status(502).json({ error: `receipt parsing failed: ${(err as Error).message}` });
    return;
  }

  const info = db
    .prepare(
      "INSERT INTO receipts (user_id, merchant, amount, receipt_date, category, patient, image_path, confidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(
      DEFAULT_USER_ID,
      parsed.merchant,
      parsed.amount,
      parsed.date,
      parsed.category,
      patient,
      req.file.path,
      parsed.confidence
    );

  const receipt = getReceipt(String(info.lastInsertRowid))!;
  res.status(201).json(receiptToApi(receipt));
});

// 6 ⭐ GET /api/receipts — history
receiptsRouter.get("/", (_req, res) => {
  const rows = db
    .prepare("SELECT * FROM receipts WHERE user_id = ? ORDER BY id DESC")
    .all(DEFAULT_USER_ID) as ReceiptRow[];
  res.json(rows.map(receiptToApi));
});

// 7 ⭐ GET /api/receipts/:id — one receipt with its check results
receiptsRouter.get("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    res.status(404).json({ error: "receipt not found" });
    return;
  }
  const claims = db
    .prepare("SELECT channel, status, amount FROM claims WHERE receipt_id = ?")
    .all(receipt.id) as { channel: string; status: string; amount: number }[];
  res.json({ ...receiptToApi(receipt), claims });
});

// 8 ⭐ PATCH /api/receipts/:id — fix misread details
receiptsRouter.patch("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    res.status(404).json({ error: "receipt not found" });
    return;
  }
  const { merchant, amount, category, patient, date } = req.body ?? {};
  if (amount !== undefined && (!Number.isFinite(Number(amount)) || Number(amount) < 0)) {
    res.status(400).json({ error: "amount must be a non-negative number" });
    return;
  }
  if (category !== undefined && !["dental", "medical", "optical", "wellness"].includes(category)) {
    res.status(400).json({ error: "category must be dental|medical|optical|wellness" });
    return;
  }
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    res.status(400).json({ error: "date must be YYYY-MM-DD" });
    return;
  }

  db.prepare(
    "UPDATE receipts SET merchant = ?, amount = ?, category = ?, patient = ?, receipt_date = ?, confidence = 1 WHERE id = ?"
  ).run(
    typeof merchant === "string" ? merchant : receipt.merchant,
    amount !== undefined ? Math.round(Number(amount)) : receipt.amount,
    typeof category === "string" ? category : receipt.category,
    typeof patient === "string" ? patient : receipt.patient,
    date !== undefined ? String(date) : receipt.receipt_date,
    receipt.id
  );
  res.json(receiptToApi(getReceipt(req.params.id)!));
});

// 9 DELETE /api/receipts/:id
receiptsRouter.delete("/:id", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    res.status(404).json({ error: "receipt not found" });
    return;
  }
  db.prepare("DELETE FROM receipts WHERE id = ?").run(receipt.id);
  res.json({ deleted: true });
});

// 10 ⭐ POST /api/receipts/:id/check — run all three checks
receiptsRouter.post("/:id/check", (req, res) => {
  const receipt = getReceipt(req.params.id);
  if (!receipt) {
    res.status(404).json({ error: "receipt not found" });
    return;
  }

  const user = db
    .prepare("SELECT employer, insurance_plan FROM users WHERE id = ?")
    .get(DEFAULT_USER_ID) as { employer: string; insurance_plan: string };

  const benefits = db
    .prepare("SELECT category, annual_limit, reset_month, deadline FROM benefits WHERE employer = ?")
    .all(user.employer) as { category: string; annual_limit: number; reset_month: number; deadline: string }[];
  const insuranceRules = db
    .prepare("SELECT category, covered, annual_limit, exclusion_notes FROM insurance WHERE plan = ?")
    .all(user.insurance_plan) as {
    category: string;
    covered: number;
    annual_limit: number;
    exclusion_notes: string;
  }[];
  const reliefRules = db
    .prepare("SELECT category, lhdn_section, relief_limit, eligibility_notes FROM relief_rules")
    .all() as { category: string; lhdn_section: string; relief_limit: number; eligibility_notes: string }[];

  // Exclude this receipt's own claims so re-running a check is idempotent
  const usage = priorUsage(DEFAULT_USER_ID);
  db.prepare("SELECT channel, amount FROM claims WHERE receipt_id = ?").all(receipt.id).forEach((row) => {
    const c = row as { channel: string; amount: number };
    const map = c.channel === "company" ? usage.company : c.channel === "insurance" ? usage.insurance : usage.tax;
    map[receipt.category] = Math.max(0, (map[receipt.category] ?? 0) - c.amount);
  });

  const companyResult = checkCompany(receipt, benefits, usage.company);
  const insuranceResult = checkInsurance(receipt, insuranceRules, usage.insurance);
  const taxResult = checkTax(receipt, reliefRules, usage.tax);

  // Record claims for every channel that could return money to the user
  db.prepare("DELETE FROM claims WHERE receipt_id = ? AND status = 'pending'").run(receipt.id);
  const insertClaim = db.prepare(
    "INSERT INTO claims (receipt_id, channel, status, amount) VALUES (?, ?, 'pending', ?)"
  );
  for (const result of [companyResult, insuranceResult, taxResult]) {
    if (result.amount > 0) insertClaim.run(receipt.id, result.channel, result.amount);
  }

  const outOfPocket = Math.max(
    0,
    receipt.amount - companyResult.amount - insuranceResult.amount
  );

  res.json({
    receipt_id: `r_${String(receipt.id).padStart(3, "0")}`,
    out_of_pocket: outOfPocket,
    results: [companyResult, insuranceResult, taxResult],
  });
});
