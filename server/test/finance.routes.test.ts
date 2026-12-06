import { afterAll, describe, expect, it } from "vitest";
import { db } from "../src/db/index.js";
import { createTestApp, setupTestEnv, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

const as = (id: number) => ({ "X-Profile-Id": String(id) });
const api = (id = 1) => ({
  get: (u: string) => testRequest(app).get(u).set(as(id)),
  post: (u: string, b: object) => testRequest(app).post(u).set(as(id)).send(b),
  patch: (u: string, b: object) => testRequest(app).patch(u).set(as(id)).send(b),
  put: (u: string, b: object) => testRequest(app).put(u).set(as(id)).send(b),
  del: (u: string) => testRequest(app).delete(u).set(as(id)),
});

async function newProfile(name: string) {
  const res = await testRequest(app).post("/api/profiles").send({ name, dob: "1995-02-03" });
  expect(res.status).toBe(201);
  return res.body.profile.id as number;
}

describe("accounts and net assets", () => {
  it("a new profile starts with a Cash account and the built-in categories", async () => {
    const id = await newProfile("Ledger One");
    const accounts = await api(id).get("/api/accounts");
    expect(accounts.body.accounts.map((a: { name: string }) => a.name)).toEqual(["Cash"]);
    expect(accounts.body.summary.netSen).toBe(0);
    const cats = await api(id).get("/api/categories");
    expect(cats.body.categories.some((c: { key: string }) => c.key === "food")).toBe(true);
  });

  it("net assets = assets minus debts, and balances follow transactions", async () => {
    const id = await newProfile("Ledger Two");
    const a = api(id);
    const bank = (await a.post("/api/accounts", { name: "Maybank", type: "bank", openingSen: 100000 })).body;
    const card = (await a.post("/api/accounts", { name: "Visa", type: "card", cardKind: "credit", openingSen: -20000, creditLimitSen: 500000 })).body;
    let res = await a.get("/api/accounts");
    expect(res.body.summary).toMatchObject({ assetsSen: 100000, liabilitiesSen: 20000, netSen: 80000 });

    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 5000, accountId: bank.id, categoryKey: "food" }).then((r) => expect(r.status).toBe(201));
    await a.post("/api/transactions", { type: "income", date: "2026-12-02", amountSen: 30000, accountId: bank.id, categoryKey: "salary" }).then((r) => expect(r.status).toBe(201));
    // paying the card from the bank is a transfer: net assets do not move
    await a.post("/api/transactions", { type: "transfer", date: "2026-12-03", amountSen: 20000, accountId: bank.id, toAccountId: card.id }).then((r) => expect(r.status).toBe(201));
    res = await a.get("/api/accounts");
    const byName = Object.fromEntries(res.body.accounts.map((x: { name: string; balanceSen: number }) => [x.name, x.balanceSen]));
    expect(byName).toMatchObject({ Maybank: 105000, Visa: 0 });
    expect(res.body.summary.netSen).toBe(105000);
  });

  it("converts a foreign-currency account at the saved rate", async () => {
    const id = await newProfile("Ledger Three");
    const a = api(id);
    expect((await a.post("/api/accounts", { name: "Wise USD", type: "bank", currency: "USD" })).status).toBe(409);
    await a.put("/api/currencies/USD", { rateToBase: 4.5 }).then((r) => expect(r.status).toBe(200));
    const usd = (await a.post("/api/accounts", { name: "Wise USD", type: "bank", currency: "USD", openingSen: 10000 })).body;
    const res = await a.get("/api/accounts");
    expect(res.body.summary.assetsSen).toBe(45000);
    // cross-currency transfer without an explicit amount converts at the rates
    const cash = res.body.accounts.find((x: { type: string }) => x.type === "cash");
    const t = await a.post("/api/transactions", { type: "transfer", date: "2026-12-04", amountSen: 4500, accountId: cash.id, toAccountId: usd.id });
    expect(t.status).toBe(201);
    expect(t.body.toAmountSen).toBe(1000);
    expect((await a.del("/api/currencies/USD")).status).toBe(409);
  });

  it("refuses to delete an account that has transactions", async () => {
    const id = await newProfile("Ledger Four");
    const a = api(id);
    const acc = (await a.post("/api/accounts", { name: "Wallet", type: "cash" })).body;
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 100, accountId: acc.id });
    expect((await a.del(`/api/accounts/${acc.id}`)).status).toBe(409);
    expect((await a.patch(`/api/accounts/${acc.id}`, { archived: true })).status).toBe(200);
  });
});

describe("transactions", () => {
  it("validates transfers, categories and ownership", async () => {
    const id = await newProfile("Tx One");
    const other = await newProfile("Tx Two");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const bank = (await a.post("/api/accounts", { name: "B", type: "bank" })).body;
    const base = { date: "2026-12-01", amountSen: 100, accountId: cash.id };

    expect((await a.post("/api/transactions", { ...base, type: "transfer" })).status).toBe(400);
    expect((await a.post("/api/transactions", { ...base, type: "transfer", toAccountId: cash.id })).status).toBe(400);
    expect((await a.post("/api/transactions", { ...base, type: "expense", toAccountId: bank.id })).status).toBe(400);
    expect((await a.post("/api/transactions", { ...base, type: "expense", categoryKey: "salary" })).status).toBe(400);
    expect((await a.post("/api/transactions", { ...base, type: "expense", categoryKey: "nope" })).status).toBe(400);
    expect((await a.post("/api/transactions", { ...base, type: "expense", date: "2026-02-30" })).status).toBe(400);
    // another profile's account is invisible
    expect((await api(other).post("/api/transactions", { ...base, type: "expense" })).status).toBe(404);
  });

  it("lists by date range with filters and totals, and keeps profiles apart", async () => {
    const id = await newProfile("Feed One");
    const other = await newProfile("Feed Two");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 1200, accountId: cash.id, categoryKey: "food", note: "Nasi lemak" });
    await a.post("/api/transactions", { type: "expense", date: "2026-11-15", amountSen: 800, accountId: cash.id, categoryKey: "transport" });
    await a.post("/api/transactions", { type: "income", date: "2026-12-05", amountSen: 500000, accountId: cash.id, categoryKey: "salary" });

    const dec = await a.get("/api/transactions?from=2026-12-01&to=2026-12-31");
    expect(dec.body.items).toHaveLength(2);
    expect(dec.body.totals).toMatchObject({ expenseSen: 1200, incomeSen: 500000 });
    expect(dec.body.items[0].date >= dec.body.items[1].date).toBe(true);

    const food = await a.get("/api/transactions?categories=food");
    expect(food.body.items).toHaveLength(1);
    expect((await a.get("/api/transactions?q=nasi")).body.items).toHaveLength(1);
    expect((await api(other).get("/api/transactions")).body.items).toHaveLength(0);
  });

  it("edits and deletes", async () => {
    const id = await newProfile("Edit One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const t = (await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 1000, accountId: cash.id, categoryKey: "food" })).body;
    const patched = await a.patch(`/api/transactions/${t.id}`, { amountSen: 2500, note: "lunch" });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ amountSen: 2500, note: "lunch" });
    expect((await a.del(`/api/transactions/${t.id}`)).status).toBe(200);
    expect((await a.get("/api/transactions")).body.items).toHaveLength(0);
  });
});

describe("categories and groups", () => {
  it("adds a custom category, which a budget can use, and blocks deleting built-ins", async () => {
    const id = await newProfile("Cat One");
    const a = api(id);
    const created = await a.post("/api/categories", { name: "Pet care", kind: "expense" });
    expect(created.status).toBe(201);
    expect(created.body.key).toBe("custom_pet_care");
    expect((await a.post("/api/budgets", { category: "custom_pet_care", limitSen: 10000 })).status).toBe(201);
    expect((await a.post("/api/budgets", { category: "nonsense", limitSen: 10000 })).status).toBe(400);
    // budgets count ledger spending too
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const month = new Date().toISOString().slice(0, 7);
    await a.post("/api/transactions", { type: "expense", date: `${month}-01`, amountSen: 9000, accountId: cash.id, categoryKey: "custom_pet_care" });
    const budgets = (await a.get("/api/budgets")).body.budgets;
    expect(budgets[0]).toMatchObject({ category: "custom_pet_care", usedSen: 9000, level: "amber" });
    expect((await a.del("/api/categories/food")).status).toBeGreaterThanOrEqual(400);
  });

  it("groups total their transactions and unlabel on delete", async () => {
    const id = await newProfile("Group One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const g = (await a.post("/api/groups", { name: "Penang trip" })).body;
    expect((await a.post("/api/groups", { name: "penang trip" })).status).toBe(409);
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 3000, accountId: cash.id, groupId: g.id });
    expect((await a.get("/api/groups")).body.groups[0]).toMatchObject({ expenseSen: 3000, count: 1 });
    await a.del(`/api/groups/${g.id}`);
    expect((await a.get("/api/transactions")).body.items[0].groupId ?? null).toBeNull();
  });
});

describe("goals tied to an account", () => {
  it("contributes only what the account can spare and refuses debt accounts", async () => {
    const id = await newProfile("Goal One");
    const a = api(id);
    const sav = (await a.post("/api/accounts", { name: "ASB", type: "savings", openingSen: 100000 })).body;
    const card = (await a.post("/api/accounts", { name: "Visa", type: "card", cardKind: "credit" })).body;
    expect((await a.post("/api/goals", { name: "Bad", targetSen: 1000, accountId: card.id })).status).toBe(400);
    const goal = (await a.post("/api/goals", { name: "Laptop", targetSen: 500000, accountId: sav.id })).body.goal;
    expect(goal.accountName).toBe("ASB");
    const ok = await a.post(`/api/goals/${goal.id}/contribute`, { amountSen: 60000 });
    expect(ok.status).toBe(200);
    expect(ok.body.goal.savedSen).toBe(60000);
    expect((await a.post(`/api/goals/${goal.id}/contribute`, { amountSen: 60000 })).status).toBe(409);
    expect((await a.post(`/api/goals/${goal.id}/contribute`, { amountSen: -70000 })).status).toBe(409);
    expect((await a.post(`/api/goals/${goal.id}/contribute`, { amountSen: -10000 })).body.goal.savedSen).toBe(50000);
  });
});

describe("profile lifecycle", () => {
  it("deleting a profile removes its accounts and transactions", async () => {
    const id = await newProfile("Gone One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const bank = (await a.post("/api/accounts", { name: "B", type: "bank" })).body;
    await a.post("/api/transactions", { type: "transfer", date: "2026-12-01", amountSen: 100, accountId: cash.id, toAccountId: bank.id });
    await a.post("/api/groups", { name: "Trip" });
    expect((await testRequest(app).delete(`/api/profiles/${id}`)).status).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?").get(id)).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id = ?").get(id)).toEqual({ n: 0 });
  });
});

describe("review", () => {
  it("summarises a period, excluding transfers, with a zero-filled series", async () => {
    const id = await newProfile("Review One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const bank = (await a.post("/api/accounts", { name: "B", type: "bank" })).body;
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 4000, accountId: cash.id, categoryKey: "food" });
    await a.post("/api/transactions", { type: "expense", date: "2026-12-03", amountSen: 6000, accountId: bank.id, categoryKey: "transport" });
    await a.post("/api/transactions", { type: "income", date: "2026-12-02", amountSen: 100000, accountId: bank.id, categoryKey: "salary" });
    await a.post("/api/transactions", { type: "transfer", date: "2026-12-02", amountSen: 9000, accountId: bank.id, toAccountId: cash.id });
    await a.post("/api/transactions", { type: "expense", date: "2026-11-30", amountSen: 1000, accountId: cash.id, categoryKey: "food" });

    const res = await a.get("/api/review?from=2026-12-01&to=2026-12-07");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ expenseSen: 10000, incomeSen: 100000, netSen: 90000, days: 7, bucket: "day" });
    expect(res.body.series).toHaveLength(7);
    expect(res.body.expenseByCategory[0]).toMatchObject({ category: "transport", sen: 6000, sharePercent: 60 });
    expect(res.body.previous).toMatchObject({ expenseSen: 1000 });
    const filtered = await a.get(`/api/review?from=2026-12-01&to=2026-12-07&accounts=${cash.id}`);
    expect(filtered.body.expenseSen).toBe(4000);
    expect((await a.get("/api/review?from=2026-12-09&to=2026-12-01")).status).toBe(400);
    expect((await a.get("/api/review")).status).toBe(400);
  });
});

describe("recurring transactions and instalments", () => {
  const isoDaysAgo = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  it("a weekly rule backfills each past occurrence once, and again changes nothing", async () => {
    const id = await newProfile("Rec One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const rule = await a.post("/api/recurring", { type: "expense", amountSen: 1000, accountId: cash.id, categoryKey: "food", note: "Weekly treat", frequency: "weekly", startDate: isoDaysAgo(15) });
    expect(rule.status).toBe(201);
    const items = (await a.get("/api/transactions")).body.items.filter((i: { recurringId: number | null }) => i.recurringId === rule.body.id);
    expect(items).toHaveLength(3); // 15, 8 and 1 days ago
    expect((await a.get("/api/transactions")).body.items.filter((i: { recurringId: number | null }) => i.recurringId === rule.body.id)).toHaveLength(3);
    expect(rule.body.nextDate > isoDaysAgo(0)).toBe(true);
    expect((await a.get("/api/accounts")).body.accounts[0].balanceSen).toBe(-3000);
    // pausing stops new ones; deleting keeps the ones already made
    await a.patch(`/api/recurring/${rule.body.id}`, { active: false });
    expect((await a.del(`/api/recurring/${rule.body.id}`)).status).toBe(200);
    expect((await a.get("/api/transactions")).body.items).toHaveLength(3);
  });

  it("a monthly rule on the 31st lands on the last day of short months", async () => {
    const { occurrence } = await import("../src/finance/schedule.js");
    expect(occurrence("2026-01-31", "monthly", 1)).toBe("2026-02-28");
    expect(occurrence("2026-01-31", "monthly", 2)).toBe("2026-03-31");
    expect(occurrence("2028-02-29", "yearly", 1)).toBe("2029-02-28");
    expect(occurrence("2026-12-30", "monthly", 2)).toBe("2027-02-28");
  });

  it("an instalment plan splits the total, pays what is due and the last part takes the rounding", async () => {
    const { instalmentAmount } = await import("../src/finance/schedule.js");
    expect([0, 1, 2].map((i) => instalmentAmount(1000, 3, i))).toEqual([333, 333, 334]);

    const id = await newProfile("Inst One");
    const a = api(id);
    const card = (await a.post("/api/accounts", { name: "Visa", type: "card", cardKind: "credit" })).body;
    const start = new Date();
    start.setMonth(start.getMonth() - 2);
    const startDate = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-01`;
    const plan = await a.post("/api/instalments", { name: "Phone", totalSen: 120000, months: 12, startDate, accountId: card.id, categoryKey: "shopping" });
    expect(plan.status).toBe(201);
    expect(plan.body).toMatchObject({ paidCount: 3, monthlySen: 10000, paidSen: 30000, done: false });
    const list = await a.get("/api/instalments");
    expect(list.body.plans[0].paidCount).toBe(3);
    expect((await a.get("/api/accounts")).body.accounts.find((x: { id: number }) => x.id === card.id).balanceSen).toBe(-30000);
    // an account that a plan uses cannot be deleted
    expect((await a.del(`/api/accounts/${card.id}`)).status).toBe(409);
  });
});

describe("data export / import and CSV import", () => {
  it("round-trips a ledger into another profile without duplicating on a second import", async () => {
    const src = await newProfile("Export One");
    const a = api(src);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const bank = (await a.post("/api/accounts", { name: "Maybank", type: "bank", openingSen: 5000 })).body;
    const g = (await a.post("/api/groups", { name: "Trip" })).body;
    await a.post("/api/categories", { name: "Pet care", kind: "expense" });
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 1234, accountId: cash.id, categoryKey: "custom_pet_care", note: "Kibble", groupId: g.id });
    await a.post("/api/transactions", { type: "transfer", date: "2026-12-02", amountSen: 500, accountId: bank.id, toAccountId: cash.id });
    const exported = (await a.get("/api/data/export")).body;
    expect(exported.format).toBe("jimatku-ledger");
    expect(exported.transactions).toHaveLength(2);

    const dst = await newProfile("Export Two");
    const b = api(dst);
    const first = await b.post("/api/data/import", exported);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ accounts: 1, groups: 1, categories: 1, transactions: 2 }); // Cash already existed
    const again = await b.post("/api/data/import", exported);
    expect(again.body).toMatchObject({ accounts: 0, groups: 0, transactions: 0, skipped: 2 });
    const items = (await b.get("/api/transactions")).body.items;
    expect(items.find((i: { note: string }) => i.note === "Kibble")).toMatchObject({ category: "custom_pet_care", groupName: "Trip" });
    expect((await b.post("/api/data/import", { format: "nope" })).status).toBe(400);
  });

  it("exports transactions as CSV and neutralises formulas", async () => {
    const id = await newProfile("Csv One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    await a.post("/api/transactions", { type: "expense", date: "2026-12-01", amountSen: 100, accountId: cash.id, note: "=HYPERLINK(\"x\")" });
    const res = await a.get("/api/data/transactions.csv");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Date,Type,Amount");
    expect(res.text).toContain("'=HYPERLINK");
  });

  it("imports CSV rows as transactions on an account, and flags duplicates the next time", async () => {
    const id = await newProfile("Import One");
    const a = api(id);
    const cash = (await a.get("/api/accounts")).body.accounts[0];
    const rows = [{ date: "2026-12-01", description: "Mamak stall", amountSen: 1500, category: "food" }, { date: "2026-12-02", description: "Odd", amountSen: 900, category: "not_a_category" }];
    const res = await a.post("/api/import/csv/confirm", { fileName: "x.csv", accountId: cash.id, rows });
    expect(res.status).toBe(201);
    const items = (await a.get("/api/transactions")).body.items;
    expect(items).toHaveLength(2);
    expect(items.find((i: { note: string }) => i.note === "Odd").category).toBe("other");
    expect((await a.get("/api/accounts")).body.accounts[0].balanceSen).toBe(-2400);
    const preview = await a.post("/api/import/csv", { fileName: "x.csv", csv: "Date,Description,Amount\n2026-12-01,Mamak stall,15.00\n", map: { dateColumn: "Date", descriptionColumn: "Description", amountColumn: "Amount" } });
    expect(preview.body.preview[0].duplicate).toBe(true);
    expect((await a.post("/api/import/csv/confirm", { fileName: "x.csv", accountId: 99999, rows })).status).toBe(404);
  });
});
