import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("profile API", () => {
  it("GET returns the user and 5 members", async () => {
    const res = await testRequest(app).get("/api/profile");
    expect(res.status).toBe(200);
    expect(res.body.members).toHaveLength(5);
    expect(res.body.user.name).toBe("Aina Rahman");
    expect(res.body.user.employerName).toBe("Acme Sdn Bhd");
    expect(res.body.user.estAnnualChargeableIncomeSen).toBe(8500000);
    // RM85,000 falls in the 19 percent band (7000001..10000000 sen)
    expect(res.body.user.marginalTaxRatePercent).toBe(19);
  });

  it("PATCH keeps omitted fields and members, and marginal rate follows the income", async () => {
    const res = await testRequest(app)
      .patch("/api/profile")
      .send({ estAnnualChargeableIncomeSen: 6000000 });
    expect(res.status).toBe(200);
    expect(res.body.members).toHaveLength(5);
    expect(res.body.user.name).toBe("Aina Rahman");
    // RM60,000 is in the 5000001..7000000 band -> 11 percent
    expect(res.body.user.marginalTaxRatePercent).toBe(11);
  });

  it("PATCH rejects invalid bodies", async () => {
    const res = await testRequest(app).patch("/api/profile").send({ estAnnualChargeableIncomeSen: -5 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_failed");
  });

  it("members CRUD validates and soft deletes", async () => {
    const created = await testRequest(app)
      .post("/api/profile/members")
      .send({ name: "Test Child", relationship: "child", dob: "2020-01-05" });
    expect(created.status).toBe(201);
    const id = created.body.id;

    const badDate = await testRequest(app)
      .post("/api/profile/members")
      .send({ name: "X", relationship: "child", dob: "2020-99-99" });
    expect(badDate.status).toBe(400);

    const del = await testRequest(app).delete(`/api/profile/members/${id}`);
    expect(del.status).toBe(200);
    const after = await testRequest(app).get("/api/profile");
    expect(after.body.members).toHaveLength(5);
  });

  it("refuses to archive the self member", async () => {
    const profile = await testRequest(app).get("/api/profile");
    const self = profile.body.members.find((m: { relationship: string }) => m.relationship === "self");
    const res = await testRequest(app).delete(`/api/profile/members/${self.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("self_undeletable");
  });
});
