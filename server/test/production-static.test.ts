import { afterAll, expect, it, vi } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
vi.mock("../src/config/env.js", async (original) => {
  const actual = await original<typeof import("../src/config/env.js")>();
  const { join } = await import("node:path");
  return { ...actual, REPO_ROOT: join(process.env.JIMATKU_TEST_DIR!, "production"), env: { ...actual.env, NODE_ENV: "production" } };
});
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
afterAll(cleanup);
const dist = path.join(process.env.JIMATKU_TEST_DIR!, "production", "web", "dist");
mkdirSync(path.join(dist, "assets"), { recursive: true });
writeFileSync(path.join(dist, "index.html"), "<!doctype html><html><body>JimatKu production</body></html>");
writeFileSync(path.join(dist, "assets", "app.js"), "console.log('JimatKu');");
const app = createTestApp();

it("serves the website and its built assets in production", async () => {
  const page = await testRequest(app).get("/");
  expect(page.status).toBe(200);
  expect(page.type).toBe("text/html");
  expect(page.text).toContain("JimatKu production");
  const asset = await testRequest(app).get("/assets/app.js");
  expect(asset.status).toBe(200);
  expect(asset.text).toContain("console.log");
});

it("keeps API responses separate from the website and hides development reset", async () => {
  const health = await testRequest(app).get("/api/health");
  expect(health.status).toBe(200);
  expect(health.body).toEqual({ status: "ok" });
  for (const url of ["/api/not-a-route", "/api/dev/reset"]) {
    const missing = await testRequest(app).get(url);
    expect(missing.status).toBe(404);
    expect(missing.type).toBe("application/json");
  }
});
