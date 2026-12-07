/** Currencies besides the base one, each with how much one unit is worth in the base currency. */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { baseCurrency } from "../finance/ledger.js";

export const currenciesRouter = Router();

const code = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "a 3-letter currency code");

const list = (userId: number) => ({
  baseCurrency: baseCurrency(userId),
  currencies: (db.prepare("SELECT code, rate_to_base FROM currencies WHERE user_id = ? ORDER BY code").all(userId) as { code: string; rate_to_base: number }[]).map((c) => ({
    code: c.code,
    rateToBase: c.rate_to_base,
  })),
});

currenciesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(list(currentUserId()));
  })
);

// PUT /api/currencies/USD { rateToBase: 4.5 } — add or update.
currenciesRouter.put(
  "/:code",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const c = code.parse(req.params.code);
    const { rateToBase } = z.object({ rateToBase: z.number().positive().max(1_000_000) }).parse(req.body ?? {});
    if (c === baseCurrency(userId)) throw badRequest("is_base", "that is already your base currency");
    db.prepare("INSERT INTO currencies (user_id, code, rate_to_base) VALUES (?, ?, ?) ON CONFLICT(user_id, code) DO UPDATE SET rate_to_base = excluded.rate_to_base").run(userId, c, rateToBase);
    res.json(list(userId));
  })
);

currenciesRouter.delete(
  "/:code",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const c = code.parse(req.params.code);
    if (!db.prepare("SELECT 1 FROM currencies WHERE user_id = ? AND code = ?").get(userId, c)) throw notFound("not_found", "currency not found");
    if (db.prepare("SELECT 1 FROM accounts WHERE user_id = ? AND currency = ?").get(userId, c)) throw conflict("currency_in_use", "an account still uses this currency");
    db.prepare("DELETE FROM currencies WHERE user_id = ? AND code = ?").run(userId, c);
    res.json(list(userId));
  })
);
