import { afterAll, beforeEach, expect, it, vi } from "vitest";
const clock = vi.hoisted(() => ({ now: "2027-02-01" }));
vi.mock("../src/lib/dates.js", async (original) => ({ ...await original<typeof import("../src/lib/dates.js")>(), today: () => clock.now }));
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { getReliefTable } from "../src/config/reliefs.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each(["2027-02-01", "2027-03-02", "2027-05-01"])("keeps upcoming filing reminders for the prior YA on %s", async (now) => {
  clock.now = now;
  const table = getReliefTable(2026)!;
  const result = await testRequest(app).get("/api/reminders");
  expect(result.status).toBe(200);
  const actual = result.body.reminders.filter((r: { type: string }) => r.type === "filing");
  const expected = [table.filing.eFilingOpens, table.filing.beFormDue].filter((d): d is string => typeof d === "string" && d >= now);
  expect(actual.map((r: { date: string }) => r.date).sort()).toEqual(expected.sort());
  for (const r of actual) expect(r.title).toContain("YA2026");
  expect(result.body.reminders.some((r: { type: string }) => r.type === "tax_year_end")).toBe(false);
});
