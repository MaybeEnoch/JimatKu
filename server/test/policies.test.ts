import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, afterAll, beforeEach } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { createExtractionJob } from "../src/ai/extractPolicy.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

const EXAMPLES = new URL("../../web/public/examples/", import.meta.url);
const exampleFiles = (dir: string) =>
  readdirSync(new URL(`${dir}/`, EXAMPLES)).map((name) => ({
    name,
    data: readFileSync(new URL(`${dir}/${name}`, EXAMPLES)),
  }));

async function upload(kind: string, files: { name: string; data: Buffer }[]) {
  let req = testRequest(app).post(`/api/policies/${kind}/documents`);
  for (const f of files) req = req.attach("files", f.data, f.name);
  return req;
}

async function extract(kind: string, documentIds: string[]) {
  const start = await testRequest(app).post(`/api/policies/${kind}/extract`).send({ documentIds });
  expect(start.status).toBe(202);
  for (let i = 0; i < 100; i++) {
    const job = await testRequest(app).get(`/api/policies/${kind}/extract/${start.body.jobId}`);
    if (job.body.status === "succeeded" || job.body.status === "failed") return job.body;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("extraction did not finish");
}

describe("company handbook", () => {
  it("reads the 3 demo files offline, edits dental to RM500 and activates version 2", async () => {
    const up = await upload("company", exampleFiles("handbook"));
    expect(up.status).toBe(201);
    expect(up.body.uploaded).toHaveLength(3);
    expect(JSON.stringify(up.body)).not.toMatch(/uploads|storage_name|[A-Za-z]:\\\\/);

    const job = await extract("company", up.body.uploaded.map((d: { id: string }) => d.id));
    expect(job.status).toBe("succeeded");
    expect(job.progress).toBe(100);
    expect(job.usedFallback).toBe(true);
    const optical = job.result.config.benefits.find((b: { id: string }) => b.id === "optical");
    expect(optical.annualLimitSen).toBe(40000);
    expect(job.result.conflicts.some((c: { path: string }) => c.path === "benefits.optical.annualLimitSen")).toBe(true);
    expect(job.result.diff).toEqual([]);
    expect(job.result.warnings).toEqual([]);
    // citations point at the uploaded documents, not the bundled ids
    const docIds = new Set(up.body.uploaded.map((d: { id: string }) => d.id));
    expect(optical.source.length).toBeGreaterThan(0);
    for (const c of optical.source) expect(docIds.has(c.documentId)).toBe(true);

    const draftId = job.result.draftVersionId;
    const config = structuredClone(job.result.config);
    config.benefits.find((b: { id: string }) => b.id === "dental").annualLimitSen = 50000;
    const put = await testRequest(app).put(`/api/policies/company/draft/${draftId}`).send(config);
    expect(put.status).toBe(200);
    const dental = put.body.config.benefits.find((b: { id: string }) => b.id === "dental");
    expect(dental.userEdited).toBe(true);
    expect(dental.confidence).toBe(1);
    expect(put.body.config.benefits.find((b: { id: string }) => b.id === "optical").userEdited).toBeUndefined();

    const act = await testRequest(app).post(`/api/policies/company/versions/${draftId}/activate`);
    expect(act.status).toBe(200);
    expect(act.body).toMatchObject({ activated: true, pendingReceiptsAffected: 0 });

    const active = await testRequest(app).get("/api/policies/company");
    expect(active.body.version).toBe(2);
    expect(active.body.config.benefits.find((b: { id: string }) => b.id === "dental").annualLimitSen).toBe(50000);
    expect(active.body.documents).toHaveLength(3);

    const versions = await testRequest(app).get("/api/policies/company/versions");
    const byVersion = Object.fromEntries(versions.body.versions.map((v: { version: number; status: string }) => [v.version, v.status]));
    expect(byVersion).toEqual({ 1: "archived", 2: "active" });

    const idOf = (n: number) => versions.body.versions.find((v: { version: number }) => v.version === n).id;
    const diff = await testRequest(app).get(`/api/policies/company/versions/${idOf(2)}/diff?from=${idOf(1)}`).expect(200);
    expect(diff.body.changes).toContainEqual(expect.objectContaining({ before: "RM300.00", after: "RM500.00" }));
    await testRequest(app).get(`/api/policies/company/versions/${idOf(2)}/diff?from=9999`).expect(404);
  });

  it("rejects a text file named .png with 415 and saves nothing", async () => {
    const [memo] = exampleFiles("handbook").filter((f) => f.name.includes("Memo"));
    const res = await upload("company", [memo, { name: "fake.png", data: Buffer.from("hello, not an image") }]);
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe("unsupported_file_type");
    expect((await testRequest(app).get("/api/policies/company")).body.documents).toHaveLength(0);
  });

  it("returns the existing document for a duplicate upload", async () => {
    const [memo] = exampleFiles("handbook").filter((f) => f.name.includes("Memo"));
    const first = await upload("company", [memo]);
    const second = await upload("company", [{ ...memo, name: "renamed.pdf" }]);
    expect(second.body.uploaded[0]).toMatchObject({ id: first.body.uploaded[0].id, duplicate: true });
    expect(second.body.documents).toHaveLength(1);
  });

  it("falls back for renamed demo files (matched by content, not name)", async () => {
    const files = exampleFiles("handbook").map((f, i) => ({ ...f, name: `scan-${i}${f.name.slice(-4)}` }));
    const up = await upload("company", files);
    const job = await extract("company", up.body.uploaded.map((d: { id: string }) => d.id));
    expect(job.usedFallback).toBe(true);
  });

  it("fails with ai_not_configured for a non-demo file and keeps the active version", async () => {
    const png = Buffer.concat([readFileSync(new URL("handbook/Acme-Benefits-at-a-Glance-2026.png", EXAMPLES)), Buffer.from([0])]);
    const up = await upload("company", [{ name: "my-handbook.png", data: png }]);
    const job = await extract("company", [up.body.uploaded[0].id]);
    expect(job.status).toBe("failed");
    expect(job.error.code).toBe("ai_not_configured");
    expect(job.error.message).toMatch(/ILMU_API_KEY/);
    const active = await testRequest(app).get("/api/policies/company");
    expect(active.body.version).toBe(1);
  });

  it("rejects an invalid draft with 422 and field paths", async () => {
    const draft = await testRequest(app).post("/api/policies/company/drafts").send({ from: "active" });
    expect(draft.status).toBe(201);
    const config = draft.body.config;
    config.benefits[0].perVisitLimitSen = config.benefits[0].annualLimitSen + 100;
    const put = await testRequest(app).put(`/api/policies/company/draft/${draft.body.id}`).send(config);
    expect(put.status).toBe(422);
    expect(put.body.error.code).toBe("policy_invalid");
    expect(put.body.error.details).toContainEqual({ path: "benefits.0.perVisitLimitSen", message: "cannot be more than the annual limit" });
  });

  it("rejects a second extraction while one is running", async () => {
    const up = await upload("company", exampleFiles("handbook"));
    const ids = up.body.uploaded.map((d: { id: string }) => d.id);
    const runningId = createExtractionJob("company", ids); // queued, never started
    const second = await testRequest(app).post("/api/policies/company/extract").send({ documentIds: ids });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: "extraction_in_progress", details: { jobId: runningId } });
    // the other kind is not blocked
    const ins = await upload("insurance", exampleFiles("insurance"));
    const other = await extract("insurance", ins.body.uploaded.map((d: { id: string }) => d.id));
    expect(other.status).toBe("succeeded");
  });

  it("serves the catalog, a valid template, drafts from template and reset-demo", async () => {
    const cat = await testRequest(app).get("/api/policies/company/catalog");
    expect(cat.status).toBe(200);
    expect(cat.body.expenseTypes).toHaveLength(53);
    expect(cat.body.entries.some((e: { path: string }) => e.path === "benefits[].relationshipEffectiveFrom")).toBe(true);

    const tpl = await testRequest(app).post("/api/policies/company/drafts").send({ from: "template" });
    const act = await testRequest(app).post(`/api/policies/company/versions/${tpl.body.id}/activate`);
    expect(act.status).toBe(200);

    const reset = await testRequest(app).post("/api/policies/company/reset-demo");
    expect(reset.body).toMatchObject({ activated: true, version: 3, source: "seed" });
    expect(reset.body.config.benefits).toHaveLength(14);
  });

  it("edits and deletes documents, and 404s an unknown kind", async () => {
    const up = await upload("company", exampleFiles("handbook").slice(0, 1));
    const id = up.body.uploaded[0].id;
    const patch = await testRequest(app)
      .patch(`/api/policies/company/documents/${id}`)
      .send({ title: "Handbook", issuedOn: "2025-12-15", precedence: 5 });
    expect(patch.body).toMatchObject({ title: "Handbook", issuedOn: "2025-12-15", precedence: 5 });
    const bad = await testRequest(app).patch(`/api/policies/company/documents/${id}`).send({ issuedOn: "2025-02-30" });
    expect(bad.status).toBe(400);
    const del = await testRequest(app).delete(`/api/policies/company/documents/${id}`);
    expect(del.status).toBe(200);
    const file = await testRequest(app).get(up.body.uploaded[0].fileUrl);
    expect(file.status).toBe(404);
    expect((await testRequest(app).get("/api/policies/travel")).status).toBe(404);
  });
});

describe("insurance policy", () => {
  it("reads the 2 demo files offline: OPD GP RM100 per visit, co-insurance 10% capped at RM3,000", async () => {
    const up = await upload("insurance", exampleFiles("insurance"));
    expect(up.body.uploaded).toHaveLength(2);
    const job = await extract("insurance", up.body.uploaded.map((d: { id: string }) => d.id));
    expect(job.status).toBe("succeeded");
    expect(job.usedFallback).toBe(true);
    const cfg = job.result.config;
    expect(cfg.benefits.find((b: { id: string }) => b.id === "opd_gp").limitSen).toBe(10000);
    expect(cfg.coInsurance).toEqual({ percent: 10, capPerYearSen: 300000 });
    expect(job.result.diff).toEqual([]);
    expect(job.result.conflicts).toEqual([]);

    const act = await testRequest(app).post(`/api/policies/insurance/versions/${job.result.draftVersionId}/activate`);
    expect(act.status).toBe(200);
    expect((await testRequest(app).get("/api/policies/insurance")).body.version).toBe(2);
  });
});
