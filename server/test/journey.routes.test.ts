import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestApp, setupTestEnv } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("GET /api/progress", () => {
  it("starts empty with nextStep 0", async () => {
    const res = await request(app).get("/api/progress").expect(200);
    expect(res.body).toEqual({ steps: [], nextStep: 0 });
  });
});

describe("POST /api/progress", () => {
  it("marks a step complete and moves nextStep forward", async () => {
    const res = await request(app).post("/api/progress").send({ step: 0 }).expect(201);
    expect(res.body.steps).toEqual([{ step: 0, completedAt: expect.any(String) }]);
    expect(res.body.nextStep).toBe(1);
  });

  it("is idempotent for the same step", async () => {
    await request(app).post("/api/progress").send({ step: 0 }).expect(201);
    const res = await request(app).get("/api/progress").expect(200);
    expect(res.body.steps).toHaveLength(1);
    expect(res.body.nextStep).toBe(1);
  });

  it("rejects a step outside 0-7", async () => {
    await request(app).post("/api/progress").send({ step: 8 }).expect(400);
    await request(app).post("/api/progress").send({ step: -1 }).expect(400);
  });
});

describe("POST /api/tax/estimate", () => {
  it("reproduces the demo scenario: RM54,000/EPF 5,940/PCB 1,200 → refund 240", async () => {
    const res = await request(app)
      .post("/api/tax/estimate")
      .send({
        employmentIncomeSen: 5400000,
        epfSen: 594000,
        pcbPaidSen: 120000,
      })
      .expect(200);
    expect(res.body.result.chargeableIncomeSen).toBe(4100000);
    expect(res.body.result.outcome).toBe("refund");
    expect(res.body.result.amountSen).toBe(24000);
    expect(res.body.disclaimer).toContain("Estimate only");
  });

  it("defaults optional inputs to zero", async () => {
    const res = await request(app).post("/api/tax/estimate").send({ employmentIncomeSen: 1000000 }).expect(200);
    expect(res.body.result.reliefsSen).toBe(900000);
  });

  it("rejects negative or non-integer amounts", async () => {
    await request(app).post("/api/tax/estimate").send({ employmentIncomeSen: -1 }).expect(400);
    await request(app).post("/api/tax/estimate").send({ employmentIncomeSen: 100.5 }).expect(400);
  });
});

describe("GET /api/tax/facts", () => {
  it("returns the facts file with verified flags", async () => {
    const res = await request(app).get("/api/tax/facts").expect(200);
    expect(res.body.facts.bands.length).toBeGreaterThan(5);
    expect(res.body.file.facts.filing_threshold.verified).toBe(false);
    expect(res.body.file.facts.filing_threshold.source_url).toContain("hasil.gov.my");
  });
});

describe("PATCH /api/profile language", () => {
  it("stores and returns the UI language", async () => {
    const res = await request(app).patch("/api/profile").send({ language: "zh" }).expect(200);
    expect(res.body.user.language).toBe("zh");
    const get = await request(app).get("/api/profile").expect(200);
    expect(get.body.user.language).toBe("zh");
  });

  it("rejects an unsupported language", async () => {
    await request(app).patch("/api/profile").send({ language: "fr" }).expect(400);
  });
});
