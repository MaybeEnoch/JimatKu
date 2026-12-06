import { afterAll, describe, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { example, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

const add = (body: Record<string, unknown>, profile = 1) =>
  testRequest(app).post("/api/expenses").set("X-Profile-Id", String(profile)).send(body);
const list = (qs = "", profile = 1) => testRequest(app).get(`/api/expenses?${qs}`).set("X-Profile-Id", String(profile));

describe("expense tracker API", () => {
  it("adds an expense and guesses the category from the description", async () => {
    const res = await add({ date: "2026-11-05", description: "Starbucks coffee", amountSen: 1850 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ description: "Starbucks coffee", category: "food", amountSen: 1850, editable: true, hasFile: false });
  });

  it("an explicit category wins over the guess", async () => {
    const res = await add({ date: "2026-11-06", description: "Starbucks gift card", amountSen: 5000, category: "shopping" });
    expect(res.body.category).toBe("shopping");
  });

  it("rejects bad input", async () => {
    expect((await add({ date: "2026-02-30", description: "x", amountSen: 100 })).status).toBe(400);
    expect((await add({ date: "2026-11-05", description: "", amountSen: 100 })).status).toBe(400);
    expect((await add({ date: "2026-11-05", description: "x", amountSen: 0 })).status).toBe(400);
    expect((await add({ date: "2026-11-05", description: "x", amountSen: 12.5 })).status).toBe(400);
    expect((await add({ date: "2026-11-05", description: "x", amountSen: 100, category: "nope" })).status).toBe(400);
    expect((await list("month=2026-13")).status).toBe(400);
  });

  it("lists a month with totals, category shares and days, newest first", async () => {
    await add({ date: "2026-11-05", description: "Mamak dinner", amountSen: 2150 });
    await add({ date: "2026-10-20", description: "Grab to office", amountSen: 1200 });
    const res = await list("month=2026-11");
    expect(res.status).toBe(200);
    expect(res.body.month).toBe("2026-11");
    expect(res.body.count).toBe(3);
    expect(res.body.totalSen).toBe(1850 + 5000 + 2150);
    expect(res.body.prevTotalSen).toBe(1200);
    expect(res.body.days.map((d: { date: string }) => d.date)).toEqual(["2026-11-06", "2026-11-05"]);
    expect(res.body.days[1].totalSen).toBe(1850 + 2150);
    const food = res.body.byCategory.find((c: { category: string }) => c.category === "food");
    expect(food).toMatchObject({ sen: 4000, budgetLimitSen: null, level: null });
    expect(res.body.byCategory.reduce((n: number, c: { sharePercent: number }) => n + c.sharePercent, 0)).toBeGreaterThanOrEqual(99);
  });

  it("filters the list by category and text but keeps month totals", async () => {
    const byCat = await list("month=2026-11&category=food");
    expect(byCat.body.days.flatMap((d: { items: unknown[] }) => d.items)).toHaveLength(2);
    expect(byCat.body.totalSen).toBe(9000);
    const byText = await list("month=2026-11&q=mamak");
    expect(byText.body.days.flatMap((d: { items: { description: string }[] }) => d.items).map((i: { description: string }) => i.description)).toEqual(["Mamak dinner"]);
  });

  it("shows budget level against the month's spending", async () => {
    await testRequest(app).post("/api/budgets").send({ category: "food", limitSen: 4500 });
    const res = await list("month=2026-11");
    const food = res.body.byCategory.find((c: { category: string }) => c.category === "food");
    expect(food).toMatchObject({ budgetLimitSen: 4500, level: "amber" });
  });

  it("edits and deletes a hand-added expense", async () => {
    const created = await add({ date: "2026-09-01", description: "Parking", amountSen: 300 });
    const id = created.body.id as number;
    const patched = await testRequest(app).patch(`/api/expenses/${id}`).send({ amountSen: 500, category: "transport" });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ amountSen: 500, category: "transport", description: "Parking" });
    expect((await testRequest(app).patch(`/api/expenses/${id}`).send({})).status).toBe(400);
    expect((await testRequest(app).delete(`/api/expenses/${id}`)).status).toBe(200);
    expect((await testRequest(app).delete(`/api/expenses/${id}`)).status).toBe(404);
  });

  it("does not let a receipt with a file be edited or deleted here", async () => {
    const id = await uploadOne(app, example("01-dental-aina-rm480.png"));
    await testRequest(app).patch(`/api/receipts/${id}`).send({ date: "2026-11-09", acknowledgeWarnings: true });
    const month = (await testRequest(app).get(`/api/receipts/${id}`)).body.date?.slice(0, 7) ?? "2026-11";
    const item = (await list(`month=${month}`)).body.days.flatMap((d: { items: { id: number }[] }) => d.items).find((i: { id: number }) => i.id === id);
    expect(item).toMatchObject({ hasFile: true, editable: false });
    expect((await testRequest(app).patch(`/api/expenses/${id}`).send({ amountSen: 1 })).status).toBe(409);
    expect((await testRequest(app).delete(`/api/expenses/${id}`)).status).toBe(409);
  });

  it("keeps each profile's expenses apart", async () => {
    const other = (await testRequest(app).post("/api/profiles").send({ name: "Other Person", dob: "1990-01-01" })).body.profile.id as number;
    expect((await list("month=2026-11", other)).body.count).toBe(0);
    const mine = await add({ date: "2026-11-07", description: "Private lunch", amountSen: 999 }, other);
    expect((await testRequest(app).patch(`/api/expenses/${mine.body.id}`).send({ amountSen: 1 })).status).toBe(404);
    expect((await list("month=2026-11")).body.days.flatMap((d: { items: { description: string }[] }) => d.items).some((i: { description: string }) => i.description === "Private lunch")).toBe(false);
  });

  it("suggests a category", async () => {
    const res = await testRequest(app).get("/api/expenses/suggest").query({ text: "TNB bill" });
    expect(res.body.category).toBe("utilities");
  });
});
