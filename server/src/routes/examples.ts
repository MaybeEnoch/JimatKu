import { Router } from "express";
import path from "node:path";
import { exampleReceipts } from "../ai/extractReceipt.js";

export const examplesRouter = Router();

// GET /api/examples/receipts: the gallery list. Never exposes the expected results or extraction.
examplesRouter.get("/receipts", (_req, res) => {
  res.json({
    examples: exampleReceipts().map((e) => ({
      id: path.parse(e.fileName).name,
      title: e.title,
      url: e.url,
      fileName: e.fileName,
      thumbnailUrl: e.url,
      headline: e.headline === true,
    })),
  });
});
