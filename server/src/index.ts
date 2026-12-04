import express from "express";
import { initSchema } from "./db/index.js";
import { seedIfEmpty } from "./db/seed.js";
import { profileRouter } from "./routes/profile.js";
import { benefitsRouter } from "./routes/benefits.js";
import { receiptsRouter } from "./routes/receipts.js";
import { claimsRouter } from "./routes/claims.js";
import { balancesRouter } from "./routes/balances.js";
import { remindersRouter } from "./routes/reminders.js";

initSchema();
seedIfEmpty();

const app = express();
app.use(express.json());

const PORT = Number(process.env.PORT ?? 4000);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/profile", profileRouter);
app.use("/api/benefits", benefitsRouter);
app.use("/api/receipts", receiptsRouter);
app.use("/api/claims", claimsRouter);
app.use("/api/balances", balancesRouter);
app.use("/api/reminders", remindersRouter);

app.listen(PORT, () => {
  console.log(`JimatKu server listening on http://localhost:${PORT}`);
});
