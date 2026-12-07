/**
 * Journey progress: which of the 8 steps (0-7) the user completed, plus the next
 * uncompleted step so the shell can resume where they left off.
 */
import { gatherInput } from "./audit.js";
import { runPrefilingChecks } from "../engine/prefiling.js";
import { getTaxFacts } from "../config/taxFacts.js";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { today } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest } from "../lib/errors.js";

export const progressRouter = Router();

export const JOURNEY_STEPS = 8;

interface ProgressRow {
  step: number;
  completed_at: string;
}

export function listProgress(userId: number = currentUserId()): { steps: { step: number; completedAt: string }[]; nextStep: number } {
  const rows = db
    .prepare("SELECT step, completed_at FROM lesson_progress WHERE user_id = ? ORDER BY step")
    .all(userId) as ProgressRow[];
  const input = rows.some(r => r.step === 6) ? gatherInput(getTaxFacts()?.taxYear ?? 2026) : null;
  const currentRows = input && runPrefilingChecks(input).length ? rows.filter(r => r.step !== 6) : rows;
  const steps = currentRows.map((r) => ({ step: r.step, completedAt: r.completed_at }));
  let nextStep = 0;
  for (let s = 0; s < JOURNEY_STEPS; s++) {
    if (!currentRows.some((r) => r.step === s)) {
      nextStep = s;
      break;
    }
    if (s === JOURNEY_STEPS - 1) nextStep = JOURNEY_STEPS; // all done
  }
  return { steps, nextStep };
}

const completeSchema = z.object({
  step: z.number().int().min(0).max(JOURNEY_STEPS - 1),
});

progressRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(listProgress());
  })
);

// POST /api/progress — mark one step complete (idempotent).
progressRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { step } = completeSchema.parse(req.body ?? {});
    if (step === 6) {
      const input = gatherInput(getTaxFacts()?.taxYear ?? 2026);
      if (!input || runPrefilingChecks(input).length) throw badRequest("audit_not_clear", "resolve the pre-filing findings before completing this step");
    }
    db.prepare(
      "INSERT INTO lesson_progress (user_id, step, completed_at) VALUES (?, ?, ?) ON CONFLICT(user_id, step) DO NOTHING"
    ).run(currentUserId(), step, today());
    res.status(201).json(listProgress());
  })
);

progressRouter.delete(
  "/",
  asyncHandler(async (_req, res) => {
    db.prepare("DELETE FROM lesson_progress WHERE user_id = ?").run(currentUserId());
    res.json({ status: "ok" });
  })
);
