import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Runs before each test file's imports, so config/env.ts sees these values.
const dir = mkdtempSync(path.join(os.tmpdir(), "jimatku-test-"));
process.env.JIMATKU_TEST_DIR = dir;
process.env.JIMATKU_DB_PATH = path.join(dir, "test.sqlite");
process.env.JIMATKU_UPLOAD_DIR = path.join(dir, "uploads");
process.env.JIMATKU_TODAY = "2026-12-04";
process.env.NODE_ENV = "test";
process.env.DEMO_FALLBACK = "1";
process.env.ILMU_BASE_URL = "http://127.0.0.1:9";
delete process.env.ILMU_API_KEY;

// Remove the temp folder after every test file, including files that never open the DB.
afterAll(async () => {
  const { closeDatabase } = await import("../src/db/index.js");
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});
