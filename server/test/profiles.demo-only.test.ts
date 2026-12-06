import { afterAll, describe, expect, it, vi } from "vitest";

// env.ts reads DEMO_ONLY once at import, so set it before anything loads.
vi.hoisted(() => {
  process.env.DEMO_ONLY = "1";
});

import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("public demo server (DEMO_ONLY=1)", () => {
  it("reports demoOnly and lists the Demo profile", async () => {
    const res = await testRequest(app).get("/api/profiles");
    expect(res.body.demoOnly).toBe(true);
    expect(res.body.profiles).toHaveLength(1);
    expect(res.body.profiles[0].isDemo).toBe(true);
  });

  it("refuses to create real profiles", async () => {
    const res = await testRequest(app).post("/api/profiles").send({ name: "Real Person", dob: "1990-01-01" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("profiles_disabled");
  });

  it("still lets the Demo profile be reset", async () => {
    const res = await testRequest(app).post("/api/profiles/1/reset");
    expect(res.status).toBe(200);
    expect(res.body.profile.isDemo).toBe(true);
  });
});
