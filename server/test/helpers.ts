import { rmSync } from "node:fs";
import request from "supertest";
import { openDatabase, closeDatabase } from "../src/db/index.js";
import { seedIfEmptyDb } from "../src/db/seed.js";
import { createApp } from "../src/app.js";
import type { Express } from "express";

/**
 * Per-test-file harness. test/setup-env.ts has already pointed the DB and uploads at a
 * fresh temp folder, fixed "today" and removed the AI key before any source module loaded.
 */
export function setupTestEnv(): () => void {
  seedIfEmptyDb(openDatabase());
  return () => {
    closeDatabase();
    const dir = process.env.JIMATKU_TEST_DIR;
    if (dir) rmSync(dir, { recursive: true, force: true });
  };
}

export function createTestApp(): Express {
  return createApp();
}

export const testRequest = (app: Express) => request(app);
