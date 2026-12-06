import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { ZodError } from "zod";
import { MulterError } from "multer";
import { AppError } from "./lib/errors.js";
import { profileRouter } from "./routes/profile.js";
import { claimsRouter, taxReliefRouter } from "./routes/claims.js";
import { filesRouter } from "./routes/files.js";
import { aiRouter } from "./routes/ai.js";
import { policiesRouter } from "./routes/policies.js";
import { receiptsRouter } from "./routes/receipts.js";
import { examplesRouter } from "./routes/examples.js";
import { balancesRouter } from "./routes/balances.js";
import { remindersRouter } from "./routes/reminders.js";
import { summaryRouter } from "./routes/summary.js";
import { devRouter } from "./routes/dev.js";
import { progressRouter } from "./routes/progress.js";
import { taxRouter } from "./routes/tax.js";
import { eaRouter } from "./routes/ea.js";
import { cheatsheetRouter } from "./routes/cheatsheet.js";
import { auditRouter } from "./routes/audit.js";
import { claimPacksRouter } from "./routes/claimPacks.js";
import { accountsRouter } from "./routes/accounts.js";
import { categoriesRouter } from "./routes/categories.js";
import { currenciesRouter } from "./routes/currencies.js";
import { dataRouter } from "./routes/data.js";
import { groupsRouter } from "./routes/groups.js";
import { instalmentsRouter, recurringRouter } from "./routes/recurring.js";
import { reviewRouter } from "./routes/review.js";
import { transactionsRouter } from "./routes/transactions.js";
import { importRouter } from "./routes/importCsv.js";
import { statementsRouter } from "./routes/statements.js";
import { budgetsRouter, goalsRouter } from "./routes/money.js";
import { profileContext, profilesRouter } from "./routes/profiles.js";
import { env, REPO_ROOT } from "./config/env.js";

export function createApp(): express.Express {
  const app = express();

  // A full ledger export can be several megabytes; every other request body stays small.
  app.use("/api/data/import", express.json({ limit: "25mb" }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Profile management needs no current profile; everything else below acts for one.
  app.use("/api/profiles", profilesRouter);
  app.use("/api", profileContext);

  app.use("/api/profile", profileRouter);
  app.use("/api/claims", claimsRouter);
  app.use("/api/tax-relief", taxReliefRouter);
  app.use("/api/files", filesRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/policies", policiesRouter);
  app.use("/api/receipts", receiptsRouter);
  app.use("/api/examples", examplesRouter);
  app.use("/api/balances", balancesRouter);
  app.use("/api/reminders", remindersRouter);
  app.use("/api/summary", summaryRouter);
  app.use("/api/progress", progressRouter);
  app.use("/api/tax", taxRouter);
  app.use("/api/ea", eaRouter);
  app.use("/api/tax/cheatsheet", cheatsheetRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/claim-packs", claimPacksRouter);
  app.use("/api/import", importRouter);
  app.use("/api/statements", statementsRouter);
  app.use("/api/accounts", accountsRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/groups", groupsRouter);
  app.use("/api/currencies", currenciesRouter);
  app.use("/api/data", dataRouter);
  app.use("/api/recurring", recurringRouter);
  app.use("/api/instalments", instalmentsRouter);
  app.use("/api/transactions", transactionsRouter);
  app.use("/api/review", reviewRouter);
  app.use("/api/budgets", budgetsRouter);
  app.use("/api/goals", goalsRouter);
  if (env.NODE_ENV !== "production") {
    app.use("/api/dev", devRouter);
  }

  // 404 for anything else under /api (registered after all routers)
  app.use("/api", (req, res) => {
    res.status(404).json({ error: { code: "not_found", message: `no route for ${req.method} ${req.originalUrl}` } });
  });

  if (env.NODE_ENV === "production") {
    app.use(express.static(path.join(REPO_ROOT, "web", "dist")));
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "validation_failed",
          message: "request validation failed",
          details: err.issues,
        },
      });
      return;
    }
    if (err instanceof SyntaxError && (err as SyntaxError & { status?: number }).status === 400) {
      res.status(400).json({ error: { code: "bad_request", message: "request body is not valid JSON" } });
      return;
    }
    if (err instanceof MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: { code: "file_too_large", message: "file exceeds the 10 MB limit" } });
        return;
      }
      if (err.code === "LIMIT_FILE_COUNT") {
        res.status(413).json({ error: { code: "too_many_files", message: "too many files in one request" } });
        return;
      }
      res.status(400).json({ error: { code: "upload_error", message: err.message } });
      return;
    }
    console.error("[internal_error]", err);
    res.status(500).json({ error: { code: "internal_error", message: "internal server error" } });
  });

  return app;
}
