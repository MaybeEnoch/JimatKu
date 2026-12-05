import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// No static imports of source modules here: they would load env.ts before the key is set.
const example = (file: string) =>
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/examples/receipts", file);

/**
 * A key is set but the network is down (ILMU_BASE_URL points at a closed port, as set in
 * setup-env.ts). The status must say "unreachable" and the example files must still work.
 * The source modules are imported after the fake key is set, so env.ts sees it.
 */
process.env.ILMU_API_KEY = "test-key-not-real";

let app: Express;
let cleanup: () => void;
let request: typeof import("./helpers.js")["testRequest"];
let idle: () => Promise<void>;
let db: typeof import("../src/db/index.js")["db"];

beforeAll(async () => {
  const helpers = await import("./helpers.js");
  cleanup = helpers.setupTestEnv();
  app = helpers.createTestApp();
  request = helpers.testRequest;
  idle = (await import("../src/ai/extractReceipt.js")).extractionIdle;
  db = (await import("../src/db/index.js")).db;
});
afterAll(() => {
  cleanup?.();
  delete process.env.ILMU_API_KEY;
});

describe("ILMU AI configured but unreachable", () => {
  it("reports configured and unreachable", async () => {
    const res = await request(app).get("/api/ai/status");
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
    expect(res.body.reachable).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain("test-key-not-real");
  });

  it("still reads an example receipt from the saved demo result", async () => {
    const res = await request(app)
      .post("/api/receipts/batch")
      .attach("files", readFileSync(example("03-optical-aina-spectacles.png")), { filename: "optical.png", contentType: "image/png" });
    expect(res.status).toBe(202);
    await idle();
    const id = res.body.items[0].receiptId as number;
    const row = db.prepare("SELECT status, extraction_source FROM receipts WHERE id = ?").get(id) as { status: string; extraction_source: string };
    expect(row.extraction_source).toBe("fallback");
    expect(["ready", "needs_review"]).toContain(row.status);
  }, 20000);
});
