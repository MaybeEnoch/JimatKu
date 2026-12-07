/**
 * v3 tax routes: expose the tax facts file (labels, sources, verified flags) and run
 * the pure estimateTax engine. Code decides every number; no AI here.
 */
import { Router } from "express";
import { z } from "zod";
import { getTaxFacts, getTaxFactsFile } from "../config/taxFacts.js";
import { estimateTax } from "../engine/estimateTax.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, unprocessable } from "../lib/errors.js";

export const taxRouter = Router();

const senAmount = z.number().int().min(0);

const estimateSchema = z.object({
  ya: z.number().int().optional(),
  employmentIncomeSen: senAmount,
  epfSen: senAmount.default(0),
  socsoEisSen: senAmount.default(0),
  lifeInsuranceSen: senAmount.default(0),
  receiptReliefSen: senAmount.default(0),
  pcbPaidSen: senAmount.default(0),
  zakatPaidSen: senAmount.default(0),
});

// GET /api/tax/facts — the whole facts file plus a convenience sen view for the UI.
taxRouter.get(
  "/facts",
  asyncHandler(async (_req, res) => {
    const facts = getTaxFacts();
    const file = getTaxFactsFile();
    if (!facts || !file) throw unprocessable("facts_unavailable", "config/tax_facts.json failed to load");
    res.json({ facts, file });
  })
);

// POST /api/tax/estimate — deterministic estimate from the config facts.
taxRouter.post(
  "/estimate",
  asyncHandler(async (req, res) => {
    const facts = getTaxFacts();
    if (!facts) throw unprocessable("facts_unavailable", "config/tax_facts.json failed to load");
    const inputs = estimateSchema.parse(req.body ?? {});
    if (inputs.ya != null && inputs.ya !== facts.taxYear) throw unprocessable("unsupported_year", "tax rules are not available for this year");
    const result = estimateTax(facts, inputs);
    res.json({ result, disclaimer: "Estimate only, not tax advice. Check with LHDN." });
  })
);
