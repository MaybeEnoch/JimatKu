import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { db } from "../src/db/index.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

async function newReceipt(): Promise<number> {
  return (await testRequest(app).post("/api/receipts/manual")).body.id;
}

describe("PATCH /api/receipts/:id validation", () => {
  it("rejects an impossible date", async () => {
    const res = await testRequest(app).patch(`/api/receipts/${await newReceipt()}`).send({ date: "2026-99-99" });
    expect(res.status).toBe(400);
  });

  it("rejects a null total", async () => {
    const res = await testRequest(app).patch(`/api/receipts/${await newReceipt()}`).send({ totalSen: null });
    expect(res.status).toBe(400);
  });

  it("rejects a member of another user or an archived member", async () => {
    const otherUser = Number(db.prepare("INSERT INTO users (name) VALUES ('Someone Else')").run().lastInsertRowid);
    const stranger = Number(
      db.prepare("INSERT INTO family_members (user_id, name, relationship, dob) VALUES (?, 'Stranger', 'self', '1990-01-01')").run(otherUser).lastInsertRowid
    );
    const id = await newReceipt();
    const res = await testRequest(app).patch(`/api/receipts/${id}`).send({ patientMemberId: stranger });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_member");

    const archived = Number(
      db.prepare("INSERT INTO family_members (user_id, name, relationship, dob, archived) VALUES (1, 'Old Grandparent', 'grandparent', '1995-01-01', 1)").run().lastInsertRowid
    );
    const res2 = await testRequest(app).patch(`/api/receipts/${id}`).send({ patientMemberId: archived });
    expect(res2.status).toBe(400);
    expect(res2.body.error.code).toBe("invalid_member");
  });

  it("rejects an unknown expense type", async () => {
    const res = await testRequest(app)
      .patch(`/api/receipts/${await newReceipt()}`)
      .send({ lineItems: [{ description: "Nasi lemak", quantity: 1, unitPriceSen: 800, amountSen: 800, expenseType: "food", flags: {} }] });
    expect(res.status).toBe(400);
  });
});
