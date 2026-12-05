import { Router } from "express";
import { clearUploads, resetDatabase } from "../scripts/reset.js";

/** Dev-only helpers; register only when NODE_ENV !== "production". */
export const devRouter = Router();

devRouter.post("/reset", (_req, res) => {
  resetDatabase();
  clearUploads();
  res.json({ status: "ok", reset: true });
});
