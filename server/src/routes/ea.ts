/**
 * EA form decoder routes (proposal 6.1).
 *
 * Privacy is enforced structurally: POST /api/ea/parse reads the uploaded image in
 * memory, sends it to ILMU vision, and DELETES it immediately — nothing about the
 * file is stored. Only numbers the user confirms go into ea_records (no IC, no name).
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { getTaxFacts } from "../config/taxFacts.js";
import { env } from "../config/env.js";
import { sniffMime, upload } from "../lib/files.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, unprocessable } from "../lib/errors.js";
import { chatJson, IlmuError, type AiAttachment } from "../ai/ilmuClient.js";
import { parseEaExtraction, eaExtractionSchema, SAMPLE_EA, type EaExtraction } from "../ai/extractEa.js";

export const eaRouter = Router();

const SYSTEM = `You read Malaysian EA forms (annual pay statements, Borang EA). Return JSON only, one object with exactly these keys:
employerName, grossSalarySen, bonusSen, allowancesSen, otherIncomeSen, epfEmployeeSen, socsoSen, eisSen, pcbPaidSen, zakatPaidSen, confidence{}, warnings[].

Rules:
1. Read only what is printed. Do not invent or estimate. Use 0 when a field is not on the form.
2. Money in integer sen (RM54,000 -> 5400000; RM5,940.80 -> 594080).
3. employerName: the company that issued the form. NEVER return the employee's name or IC number anywhere.
4. epfEmployeeSen is the EMPLOYEE share only (11%/13%). socsoSen and eisSen are the employee contributions.
5. pcbPaidSen is the total monthly tax deduction (PCB/MTD) for the year, often in a summary row.
6. confidence: 0-1 for each key above, how clearly it was printed (0.99+ when exact, lower when blurry or inferred).
7. warnings: anything unclear or missing (blurry scan, cut-off rows, handwritten corrections).`;

interface EaRow {
  id: number;
  ya: number;
  source: "sample" | "manual" | "ai";
  employer_name: string | null;
  gross_salary_sen: number;
  bonus_sen: number;
  allowances_sen: number;
  other_income_sen: number;
  epf_employee_sen: number;
  socso_sen: number;
  eis_sen: number;
  pcb_paid_sen: number;
  zakat_paid_sen: number;
  confirmed_at: string | null;
  created_at: string;
}

const rowApi = (r: EaRow) => ({
  id: r.id,
  ya: r.ya,
  source: r.source,
  employerName: r.employer_name,
  grossSalarySen: r.gross_salary_sen,
  bonusSen: r.bonus_sen,
  allowancesSen: r.allowances_sen,
  otherIncomeSen: r.other_income_sen,
  epfEmployeeSen: r.epf_employee_sen,
  socsoSen: r.socso_sen,
  eisSen: r.eis_sen,
  pcbPaidSen: r.pcb_paid_sen,
  zakatPaidSen: r.zakat_paid_sen,
  confirmedAt: r.confirmed_at,
  createdAt: r.created_at,
});

function getRow(): EaRow | undefined {
  return db.prepare("SELECT * FROM ea_records WHERE user_id = ? AND ya = ? ORDER BY id DESC LIMIT 1").get(currentUserId(), getTaxFacts()?.taxYear ?? 2026) as
    | EaRow
    | undefined;
}

/** Parse the upload in memory; the file is never written to disk. */
async function readAttachment(req: { file?: Express.Multer.File }): Promise<AiAttachment> {
  const f = req.file;
  if (!f) throw badRequest("bad_request", "upload an image or PDF of the EA form");
  if (f.size === 0) throw badRequest("empty_file", "the file is empty");
  const mime = sniffMime(f.buffer);
  return { mime: mime as AiAttachment["mime"], data: f.buffer, name: f.originalname };
}

// POST /api/ea/parse — image/PDF → EA JSON. The AI only reads; the upload is deleted after.
eaRouter.post(
  "/parse",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const attachment = await readAttachment(req);
    let extraction: EaExtraction;
    let source: "ai" | "sample" = "ai";
    let model: string | null = null;
    try {
      const result = await chatJson(
        {
          model: env.ILMU_DOC_MODEL,
          system: SYSTEM,
          user: "Read this EA form and return the JSON object. Today is 2026.",
          attachments: [attachment],
          reasoningEffort: "low",
          stream: false,
          maxTokens: 2000,
          timeoutMs: 60000,
        },
        parseEaExtraction
      );
      extraction = result.data;
      model = result.model;
    } catch (err) {
      if (!env.DEMO_FALLBACK) {
        const code = err instanceof IlmuError ? err.code : "internal_error";
        throw unprocessable(code === "ai_not_configured" ? "ai_not_configured" : "ai_unavailable", String(err instanceof Error ? err.message : err));
      }
      // Offline fallback: the built-in fictional sample EA so the demo never breaks.
      extraction = SAMPLE_EA;
      source = "sample";
    }
    // Privacy: nothing from the upload is persisted. Numbers only, and only after confirm.
    res.json({
      extraction: { ...extraction, warnings: [...extraction.warnings, ...(source === "sample" ? ["Offline demo: showing the built-in sample EA form."] : [])] },
      source,
      model,
      privacy: { imageStored: false, personalData: "none" },
    });
  })
);

// GET /api/ea — the latest confirmed EA record (if any).
eaRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const row = getRow();
    res.json({ ea: row ? rowApi(row) : null });
  })
);

const confirmSchema = z.object({
  ya: z.number().int().refine(ya => ya === getTaxFacts()?.taxYear, "tax rules are not available for this year").default(2026),
  extraction: eaExtractionSchema,
});

// POST /api/ea/confirm — store ONLY the confirmed numbers (no IC, no name, no file).
eaRouter.post(
  "/confirm",
  asyncHandler(async (req, res) => {
    const body = confirmSchema.parse(req.body ?? {});
    const e = body.extraction;
    const info = db
      .prepare(
        `INSERT INTO ea_records (user_id, ya, source, employer_name, gross_salary_sen, bonus_sen, allowances_sen,
         other_income_sen, epf_employee_sen, socso_sen, eis_sen, pcb_paid_sen, zakat_paid_sen, confirmed_at)
         VALUES (?, ?, 'ai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        currentUserId(),
        body.ya,
        e.employerName,
        e.grossSalarySen,
        e.bonusSen,
        e.allowancesSen,
        e.otherIncomeSen,
        e.epfEmployeeSen,
        e.socsoSen,
        e.eisSen,
        e.pcbPaidSen,
        e.zakatPaidSen
      );
    const row = db.prepare("SELECT * FROM ea_records WHERE id = ?").get(info.lastInsertRowid) as EaRow;
    res.status(201).json({ ea: rowApi(row) });
  })
);

// POST /api/ea/manual — manual entry path (no AI, no file).
eaRouter.post(
  "/manual",
  asyncHandler(async (req, res) => {
    const body = confirmSchema.parse(req.body ?? {});
    const e = body.extraction;
    const info = db
      .prepare(
        `INSERT INTO ea_records (user_id, ya, source, employer_name, gross_salary_sen, bonus_sen, allowances_sen,
         other_income_sen, epf_employee_sen, socso_sen, eis_sen, pcb_paid_sen, zakat_paid_sen, confirmed_at)
         VALUES (?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        currentUserId(),
        body.ya,
        e.employerName,
        e.grossSalarySen,
        e.bonusSen,
        e.allowancesSen,
        e.otherIncomeSen,
        e.epfEmployeeSen,
        e.socsoSen,
        e.eisSen,
        e.pcbPaidSen,
        e.zakatPaidSen
      );
    const row = db.prepare("SELECT * FROM ea_records WHERE id = ?").get(info.lastInsertRowid) as EaRow;
    res.status(201).json({ ea: rowApi(row) });
  })
);

// DELETE /api/ea — remove the confirmed record.
eaRouter.delete(
  "/",
  asyncHandler(async (_req, res) => {
    db.prepare("DELETE FROM ea_records WHERE user_id = ?").run(currentUserId());
    res.json({ status: "ok" });
  })
);

