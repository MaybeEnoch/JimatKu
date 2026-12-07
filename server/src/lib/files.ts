import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RequestHandler } from "express";
import multer from "multer";
import { currentUserId, runAsUser } from "./userContext.js";
import { db } from "../db/index.js";
import { env } from "../config/env.js";
import { AppError, unprocessable } from "./errors.js";

const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
});

/**
 * multer finishes in a stream callback, which no longer carries the request's profile.
 * Re-enter it so the route handler after the upload still acts for the right profile.
 */
function keepProfile(mw: RequestHandler): RequestHandler {
  return (req, res, next) => {
    const userId = currentUserId();
    mw(req, res, (err?: unknown) => runAsUser(userId, () => next(err)));
  };
}

export const upload = {
  single: (field: string) => keepProfile(multerUpload.single(field)),
  array: (field: string, maxCount?: number) => keepProfile(multerUpload.array(field, maxCount)),
};

const MAGIC: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/png", test: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: "image/webp",
    test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
  { mime: "image/gif", test: (b) => b.subarray(0, 4).toString("latin1") === "GIF8" },
  { mime: "application/pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
];

/** Detect the real MIME from magic bytes; throws 415 for anything unrecognised. */
export function sniffMime(buffer: Buffer): string {
  const hit = MAGIC.find((m) => m.test(buffer));
  if (!hit) throw new AppError(415, "unsupported_file_type", "file is not a supported image or PDF");
  if (hit.mime === "application/pdf") assertPdfNotEncrypted(buffer);
  return hit.mime;
}

function assertPdfNotEncrypted(buffer: Buffer): void {
  const head = buffer.subarray(0, 2048).toString("latin1");
  const tail = buffer.subarray(Math.max(0, buffer.length - 2048)).toString("latin1");
  if (head.includes("/Encrypt") || tail.includes("/Encrypt")) {
    throw unprocessable("pdf_encrypted", "encrypted PDFs are not supported");
  }
}

export interface FileRow {
  id: string;
  user_id: number;
  original_name: string;
  mime: string;
  size_bytes: number;
  sha256: string;
  storage_name: string;
  purpose: "receipt" | "company_doc" | "insurance_doc";
}

const newId = () => randomBytes(12).toString("hex");

/** Persist a buffer to the upload dir and record it in the files table. */
export function saveFile(
  userId: number,
  buffer: Buffer,
  originalName: string,
  mime: string,
  purpose: FileRow["purpose"]
): FileRow {
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const id = newId();
  const storageName = newId();
  mkdirSync(env.JIMATKU_UPLOAD_DIR, { recursive: true });
  const finalPath = path.join(env.JIMATKU_UPLOAD_DIR, storageName);
  const tempPath = `${finalPath}.tmp-${id}`;
  writeFileSync(tempPath, buffer);
  renameSync(tempPath, finalPath);
  try {
    db.prepare(
      `INSERT INTO files (id, user_id, original_name, mime, size_bytes, sha256, storage_name, purpose)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, userId, originalName, mime, buffer.length, sha256, storageName, purpose);
  } catch (err) {
    rmSync(finalPath, { force: true });
    throw err;
  }
  return db.prepare("SELECT * FROM files WHERE id = ?").get(id) as FileRow;
}

/** Delete the disk file + row only when no receipt or policy document still references it. */
export function deleteFileIfUnreferenced(fileId: string): void {
  const used =
    db.prepare("SELECT 1 FROM receipts WHERE file_id = ? LIMIT 1").get(fileId) ||
    db.prepare("SELECT 1 FROM policy_documents WHERE file_id = ? LIMIT 1").get(fileId);
  if (used) return;
  const row = db.prepare("SELECT storage_name FROM files WHERE id = ?").get(fileId) as
    | { storage_name: string }
    | undefined;
  if (!row) return;
  rmSync(path.join(env.JIMATKU_UPLOAD_DIR, row.storage_name), { force: true });
  db.prepare("DELETE FROM files WHERE id = ?").run(fileId);
}

export function fileUrl(fileId: string): string {
  return `/api/files/${fileId}`;
}
