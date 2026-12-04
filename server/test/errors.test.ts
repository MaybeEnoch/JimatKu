import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("error handling", () => {
  it("unknown /api route gives 404 JSON not_found", async () => {
    const res = await testRequest(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("invalid JSON body gives 400 JSON", async () => {
    const res = await testRequest(app)
      .patch("/api/profile")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it("zod validation failures return validation_failed with details", async () => {
    const res = await testRequest(app).post("/api/profile/members").send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_failed");
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  it("health endpoint works", async () => {
    const res = await testRequest(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("ai status reports configured:false without a key and never throws", async () => {
    const res = await testRequest(app).get("/api/ai/status");
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
    expect(res.body.reachable).toBe(false);
    expect(res.body.receiptModel).toBe("ilmu-mini-v3.3");
    expect(res.body.fallbackEnabled).toBe(true);
  });
});
