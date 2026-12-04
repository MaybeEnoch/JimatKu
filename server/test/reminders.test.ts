import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { confirm, example, uploadOne } from "./receiptApi.js";
import { db } from "../src/db/index.js";
import { getActiveVersion } from "../src/services/policyStore.js";
import { getReliefTable } from "../src/config/reliefs.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("GET /api/reminders", () => {
  it("lists the claim deadline for screening 04 and the tax year end, with dates taken from data", async () => {
    const id = await uploadOne(app, example("04-health-screening-mother.png"));
    await confirm(app, id);
    const res = await testRequest(app).get("/api/reminders");
    expect(res.status).toBe(200);
    const reminders = res.body.reminders as { type: string; severity: string; date: string }[];

    const deadline = reminders.find((r) => r.type === "claim_deadline" && r.date === "2026-12-19");
    expect(deadline).toBeTruthy();
    expect(["urgent", "warning"]).toContain(deadline!.severity);
    expect(reminders.some((r) => r.type === "tax_year_end")).toBe(true);

    // Every date must come from a claim, a receipt, an active config or the relief table.
    const known = new Set<string>([process.env.JIMATKU_TODAY!]);
    for (const row of db.prepare("SELECT deadline FROM claims WHERE deadline IS NOT NULL").all() as { deadline: string }[]) known.add(row.deadline);
    const text = JSON.stringify([getActiveVersion("company")?.config, getActiveVersion("insurance")?.config, getReliefTable(2026)]);
    for (const m of text.matchAll(/\d{4}-\d{2}-\d{2}/g)) known.add(m[0]);
    for (const r of reminders) expect(known, `${r.type} ${r.date}`).toContain(r.date);
  });
});
