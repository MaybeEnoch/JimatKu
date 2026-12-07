import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { example, uploadOne } from "./receiptApi.js";
import { db } from "../src/db/index.js";
import { extractionIdle } from "../src/ai/extractReceipt.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

const as = (id: number) => ({ "X-Profile-Id": String(id) });
const get = (url: string, id: number) => testRequest(app).get(url).set(as(id));

async function createProfile(name = "Sam Lee") {
  const res = await testRequest(app).post("/api/profiles").send({ name, dob: "1995-02-03", employerName: "Beta Sdn Bhd" });
  expect(res.status).toBe(201);
  return res.body.profile as { id: number; name: string; isDemo: boolean };
}

describe("profiles API", () => {
  it("lists the seeded demo profile first", async () => {
    const res = await testRequest(app).get("/api/profiles");
    expect(res.status).toBe(200);
    expect(res.body.demoOnly).toBe(false);
    expect(res.body.profiles[0]).toMatchObject({ id: 1, name: "Aina Rahman", isDemo: true });
  });

  it("creates an empty profile with only the person themself", async () => {
    const p = await createProfile();
    expect(p.isDemo).toBe(false);
    const me = await get("/api/profile", p.id);
    expect(me.body.user.name).toBe("Sam Lee");
    expect(me.body.members).toHaveLength(1);
    expect(me.body.members[0]).toMatchObject({ name: "Sam Lee", relationship: "self" });
    const receipts = await get("/api/receipts", p.id);
    expect(receipts.status).toBe(200);
    expect(receipts.body.receipts).toEqual([]);
  });

  it("validates the create body", async () => {
    const res = await testRequest(app).post("/api/profiles").send({ name: "", dob: "2025-02-30" });
    expect(res.status).toBe(400);
  });

  it("keeps each profile's data apart, including uploaded files", async () => {
    const p = await createProfile("Kim Tan");
    const demoProfile = await get("/api/profile", 1);
    expect(demoProfile.body.user.name).toBe("Aina Rahman");

    const before = (await get("/api/receipts", 1)).body;
    const header = as(p.id);
    // upload as the new profile; supertest needs the header set on the request
    const id = await (async () => {
      const res = await testRequest(app).post("/api/receipts/batch").set(header).attach("files", example("01-dental-aina-rm480.png"));
      expect(res.status).toBe(202);
      await extractionIdle();
      return res.body.items[0].receiptId as number;
    })();

    const row = db.prepare("SELECT user_id, file_id FROM receipts WHERE id = ?").get(id) as { user_id: number; file_id: string };
    expect(row.user_id).toBe(p.id);

    // visible to its owner, invisible to the demo profile
    expect((await get(`/api/receipts/${id}`, p.id)).status).toBe(200);
    expect((await get(`/api/receipts/${id}`, 1)).status).toBe(404);
    expect((await get(`/api/files/${row.file_id}`, p.id)).status).toBe(200);
    expect((await get(`/api/files/${row.file_id}`, 1)).status).toBe(404);
    expect((await get("/api/receipts", 1)).body).toEqual(before);
  });

  it("a new profile has no policies and does not read the demo's", async () => {
    const p = await createProfile("No Policy");
    const company = await get("/api/policies/company", p.id);
    expect(company.status).toBe(200);
    expect(company.body.config).toBeNull();
    expect((await get("/api/policies/insurance", p.id)).body.config).toBeNull();
    const demo = await get("/api/policies/company", 1);
    expect(demo.status).toBe(200);
    expect(JSON.stringify(demo.body)).toContain("Acme");
  });

  it("reads the profile from the cookie too, so file URLs work in <img>", async () => {
    const res = await testRequest(app).get("/api/profile").set("Cookie", "jimatku_profile=1");
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe("Aina Rahman");
  });

  it("unknown profile is a 404 profile_not_found", async () => {
    const res = await get("/api/profile", 9999);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("profile_not_found");
  });

  it("deleting a profile removes its rows and stored files, and leaves others alone", async () => {
    const p = await createProfile("Temp Person");
    const id = await (async () => {
      const res = await testRequest(app).post("/api/receipts/batch").set(as(p.id)).attach("files", example("02-gp-clinic-danish-fever.png"));
      await extractionIdle();
      return res.body.items[0].receiptId as number;
    })();
    const file = db.prepare("SELECT f.storage_name AS s FROM receipts r JOIN files f ON f.id = r.file_id WHERE r.id = ?").get(id) as { s: string };
    const stored = path.join(process.env.JIMATKU_UPLOAD_DIR!, file.s);
    expect(existsSync(stored)).toBe(true);

    const del = await testRequest(app).delete(`/api/profiles/${p.id}`);
    expect(del.status).toBe(204);
    expect(existsSync(stored)).toBe(false);
    for (const table of ["receipts", "family_members", "files", "claims", "policy_versions"]) {
      expect((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(p.id) as { n: number }).n).toBe(0);
    }
    expect((await get("/api/profile", 1)).status).toBe(200);
  });

  it("POST /demo returns the existing demo profile instead of making another", async () => {
    const res = await testRequest(app).post("/api/profiles/demo");
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({ id: 1, isDemo: true });
  });

  it("reset restores the demo to its starting state and refuses non-demo profiles", async () => {
    const real = await createProfile("Real User");
    expect((await testRequest(app).post(`/api/profiles/${real.id}/reset`)).status).toBe(409);

    await uploadOne(app, example("01-dental-aina-rm480.png"));
    const dirty = (await get("/api/receipts", 1)).body;
    expect(JSON.stringify(dirty)).toContain("receipt");
    const res = await testRequest(app).post("/api/profiles/1/reset");
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({ id: 1, isDemo: true });
    const members = await get("/api/profile", 1);
    expect(members.body.members).toHaveLength(5);
    const count = (db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE user_id = 1").get() as { n: number }).n;
    expect(count).toBe(0);
  });
});

describe("X-Demo-Today", () => {
  const addGpVisit = async (profileId: number, date: string, asOf?: string) => {
    const me = await get("/api/profile", profileId);
    const headers = { ...as(profileId), ...(asOf ? { "X-Demo-Today": asOf } : {}) };
    const created = await testRequest(app)
      .post("/api/receipts/manual")
      .set(headers)
      .send({ date, merchantName: "Klinik Ujian", totalSen: 6000, patientMemberId: me.body.members[0].id, lineItems: [{ description: "Consultation", quantity: 1, unitPriceSen: 6000, amountSen: 6000, expenseType: "gp_consultation" }] });
    expect(created.status).toBe(201);
    const confirmed = await testRequest(app).post(`/api/receipts/${created.body.id}/confirm`).set(headers).send({});
    expect(confirmed.status).toBe(200);
    return (await get(`/api/receipts/${created.body.id}`, profileId)).body.currentCheck;
  };

  it("checks a past receipt on its own day, for the Demo profile only", async () => {
    const { profile: demo } = (await testRequest(app).post("/api/profiles/demo")).body;
    const late = await addGpVisit(demo.id, "2026-01-12");
    expect(late.insurancePaysSen + late.companyPaysSen).toBe(0);
    const onTime = await addGpVisit(demo.id, "2026-01-13", "2026-01-16");
    expect(onTime.insurancePaysSen + onTime.companyPaysSen).toBe(6000);
  });

  it("is ignored for other profiles", async () => {
    const p = await createProfile("Header Test");
    await testRequest(app).post("/api/progress").set({ ...as(p.id), "X-Demo-Today": "2026-01-16" }).send({ step: 2 });
    const row = db.prepare("SELECT completed_at FROM lesson_progress WHERE user_id = ?").get(p.id) as { completed_at: string };
    expect(row.completed_at).not.toBe("2026-01-16");
  });
});
