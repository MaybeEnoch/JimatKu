import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { db } from "../src/db/index.js";
import { resetDatabase } from "../src/scripts/reset.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

function counts(): { users: number; members: number; activeVersions: number; receipts: number } {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    users: one("SELECT COUNT(*) AS n FROM users"),
    members: one("SELECT COUNT(*) AS n FROM family_members WHERE archived = 0"),
    activeVersions: one("SELECT COUNT(*) AS n FROM policy_versions WHERE status = 'active'"),
    receipts: one("SELECT COUNT(*) AS n FROM receipts"),
  };
}

describe("reset", () => {
  it("runs twice in a row and leaves the seeded state", async () => {
    // dirty the state first
    const user = db.prepare("SELECT id FROM users").get() as { id: number };
    db.prepare(`INSERT INTO receipts (user_id, status, total_sen) VALUES (?, 'ready', 100)`).run(user.id);
    expect(counts().receipts).toBe(1);

    resetDatabase();
    resetDatabase();

    const c = counts();
    expect(c.users).toBe(1);
    expect(c.members).toBe(5);
    expect(c.activeVersions).toBe(2);
    expect(c.receipts).toBe(0);
  });

  it("dev reset endpoint also works", async () => {
    const res = await testRequest(app).post("/api/dev/reset");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    const c = counts();
    expect(c.users).toBe(1);
    expect(c.members).toBe(5);
  });
});
