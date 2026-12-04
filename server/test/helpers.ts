import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { openDatabase, closeDatabase } from "../src/db/index.js";
import { seedIfEmptyDb } from "../src/db/seed.js";
import { createApp } from "../src/app.js";
import type { Express } from "express";

let tempDir: string | null = null;

/** Per-test-file harness: temp DB + upload dir, fixed "today", AI disabled. */
export function setupTestEnv(): () => void {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "jimatku-test-"));
  process.env.JIMATKU_DB_PATH = path.join(tempDir, "test.sqlite");
  process.env.JIMATKU_UPLOAD_DIR = path.join(tempDir, "uploads");
  process.env.JIMATKU_TODAY = "2026-12-04";
  delete process.env.ILMU_API_KEY;
  process.env.NODE_ENV = "test";

  openDatabase();
  seedIfEmptyDb(openDatabase());

  return () => {
    closeDatabase();
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  };
}

export function createTestApp(): Express {
  return createApp();
}

export const testRequest = (app: Express) => request(app);
