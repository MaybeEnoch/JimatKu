import { Router } from "express";
import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { notFound } from "../lib/errors.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { currentUserId } from "../lib/userContext.js";

export const filesRouter = Router();

// GET /api/files/:id — stream the stored file with the recorded MIME, no paths leaked.
filesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const row = db
      .prepare("SELECT * FROM files WHERE id = ? AND user_id = ?")
      .get(req.params.id, currentUserId()) as
      | { id: string; original_name: string; mime: string; storage_name: string }
      | undefined;
    if (!row) throw notFound("not_found", "file not found");
    const filePath = path.join(env.JIMATKU_UPLOAD_DIR, row.storage_name);
    if (!existsSync(filePath)) throw notFound("not_found", "file not found");
    res.setHeader("Content-Type", row.mime);
    res.setHeader("Content-Disposition", `inline; filename="${row.original_name.replace(/"/g, "")}"`);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    createReadStream(filePath).pipe(res);
  })
);
