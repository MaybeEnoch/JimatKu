import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Express } from "express";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Server } from "node:http";

/**
 * Regression suite for the backend review findings (BACKEND_REVIEW.md).
 * Each test gets a freshly re-seeded disposable database: upload → check →
 * mutate flows never leak state between tests.
 */

let app: Express;
let dbDir: string;
let server: Server;
let baseUrl = "";
let resetDb: () => void;

const DEMO_PNG = Buffer.from("fake-demo-image-bytes");

async function call(
  method: string,
  url: string,
  body?: unknown,
  form?: FormData
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  let payload: any = body;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(baseUrl + url, { method, headers, body: payload });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, body: parsed };
}

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "jimatku-test-"));
  process.env.JIMATKU_DB_DIR = dbDir;
  const vi = await import("vitest");
  vi.vi.resetModules();
  const { createApp } = await import("../src/app.js");
  const { db } = await import("../src/db/index.js");
  const { seedIfEmpty } = await import("../src/db/seed.js");
  app = createApp();

  resetDb = () => {
    const wipe = db.transaction(() => {
      db.exec(`
        DELETE FROM claims;
        DELETE FROM receipt_checks;
        DELETE FROM receipts;
        DELETE FROM sqlite_sequence WHERE name IN ('users','benefits','insurance','relief_rules','receipts','claims');
      `);
    });
    wipe();
    seedIfEmpty();
  };

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  resetDb();
});

afterEach(() => {});

const uploadReceipt = async (filename = "dental-receipt.png", patient = "Aina Rahman") => {
  const form = new FormData();
  form.append("image", new Blob([DEMO_PNG], { type: "image/png" }), filename);
  form.append("patient", patient);
  return call("POST", "/api/receipts", undefined, form);
};

const checkReceipt = (id: string) => call("POST", `/api/receipts/${id}/check`);

const companyClaimFor = async (receiptId: string) => {
  const claims = await call("GET", "/api/claims?all=1");
  return claims.body.find((c: any) => c.receipt_id === receiptId && c.channel === "company");
};

const dentalBalance = async () => {
  const b = await call("GET", "/api/balances");
  return b.body.company.find((x: any) => x.category === "dental");
};

describe("demo scenario (baseline)", () => {
  it("RM180 dental: company claimable RM180/120 left, insurance not covered, nothing left for tax", async () => {
    const up = await uploadReceipt();
    expect(up.status).toBe(201);
    const check = await checkReceipt(up.body.id);
    expect(check.status).toBe(200);
    const by = Object.fromEntries(check.body.results.map((r: any) => [r.channel, r]));
    expect(by.company.status).toBe("claimable");
    expect(by.company.amount).toBe(180);
    expect(by.company.remaining).toBe(120);
    expect(by.insurance.status).toBe("not_covered");
    expect(by.tax.status).toBe("not_eligible"); // fully reimbursed by the company
    expect(by.tax.amount).toBe(0);
    expect(check.body.out_of_pocket).toBe(0);
  });
});

/** Upload the demo receipt, then correct it to the given amount/category. */
const receiptOf = async (amount: number, category = "dental") => {
  const up = await uploadReceipt();
  await call("PATCH", `/api/receipts/${up.body.id}`, { amount, category });
  return up.body.id as string;
};

const resultsOf = async (id: string) => {
  const check = await checkReceipt(id);
  return { ...check.body, by: Object.fromEntries(check.body.results.map((r: any) => [r.channel, r])) };
};

describe("v2 claim waterfall: company → insurance → tax on what the user paid", () => {
  it("RM450 dental: company RM300, insurance RM0, tax RM150", async () => {
    const { by, out_of_pocket } = await resultsOf(await receiptOf(450));
    expect(by.company.amount).toBe(300);
    expect(by.insurance.amount).toBe(0);
    expect(by.tax.status).toBe("eligible");
    expect(by.tax.amount).toBe(150);
    expect(by.tax.remaining).toBe(850); // RM1,000 dental sub-limit
    expect(out_of_pocket).toBe(150);
  });

  it("dental is capped by its RM1,000 sub-limit even when the shared pool has room", async () => {
    await resultsOf(await receiptOf(450)); // tax 150
    const second = await resultsOf(await receiptOf(1200)); // company used up → 1200 left, cap 850
    expect(second.by.tax.amount).toBe(850);
    expect(second.by.tax.remaining).toBe(0);

    const third = await resultsOf(await receiptOf(100));
    expect(third.by.tax.status).toBe("limit_reached");

    const b = await call("GET", "/api/balances");
    const pool = b.body.tax.find((t: any) => t.categories.includes("dental"));
    expect(pool.used).toBe(1000);
    expect(pool.remaining).toBe(8000); // RM9,000 pool still has room
    expect(pool.sublimits).toEqual([{ category: "dental", limit: 1000, used: 1000, remaining: 0 }]);
  });

  it("recheck does not count a receipt's own tax claim against the sub-limit", async () => {
    const id = await receiptOf(450);
    await resultsOf(id);
    const again = await resultsOf(id);
    expect(again.by.tax.amount).toBe(150);
    expect(again.by.tax.remaining).toBe(850);
  });
});

describe("issue 2: recheck duplication and rejected subtraction", () => {
  it("re-check after submit does not double-count", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });

    await checkReceipt(up.body.id);

    const after = await call("GET", "/api/claims?all=1");
    const rows = after.body.filter(
      (x: any) => x.receipt_id === up.body.id && x.channel === "company" && x.status !== "rejected"
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("submitted");
    expect(await (await dentalBalance()).used).toBe(180);
  });

  it("rejected claim does not grant extra room after recheck", async () => {
    const up1 = await uploadReceipt();
    await checkReceipt(up1.body.id);
    const c1 = await companyClaimFor(up1.body.id);
    await call("PATCH", `/api/claims/${c1.id}`, { status: "submitted" });

    const up2 = await uploadReceipt();
    await checkReceipt(up2.body.id);
    const c2 = await companyClaimFor(up2.body.id);
    await call("PATCH", `/api/claims/${c2.id}`, { status: "rejected" });

    const recheck = await checkReceipt(up2.body.id);
    const by = Object.fromEntries(recheck.body.results.map((r: any) => [r.channel, r]));
    expect(by.company.status).toBe("claimable");
    expect(by.company.amount).toBe(120); // only RM120 of the RM300 limit remains
    expect(by.company.remaining).toBe(0);
  });
});

describe("issue 3: receipt corrections", () => {
  it("PATCH amount invalidates pending claims until the next check", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 50 });

    expect((await dentalBalance()).used).toBe(0);

    const recheck = await checkReceipt(up.body.id);
    const by = Object.fromEntries(recheck.body.results.map((r: any) => [r.channel, r]));
    expect(by.company.amount).toBe(50);
    expect((await dentalBalance()).used).toBe(50);
  });

  it("financial edits rejected after claims are submitted", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });

    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 50 });
    expect(res.status).toBe(409);
  });
});

describe("issue 4: period scoping", () => {
  it("previous-year receipt does not consume the current-period balance", async () => {
    const before = (await dentalBalance()).used;
    const up = await uploadReceipt();
    await call("PATCH", `/api/receipts/${up.body.id}`, { date: "2025-12-04" });
    await checkReceipt(up.body.id);
    expect((await dentalBalance()).used).toBe(before);
  });
});

describe("issue 5: allocation semantics", () => {
  it("RM250 medical: reimbursements never exceed the receipt amount", async () => {
    const up = await uploadReceipt("medical-receipt.png");
    const check = await checkReceipt(up.body.id);
    const by = Object.fromEntries(check.body.results.map((r: any) => [r.channel, r]));
    const reimburse = (by.company.amount ?? 0) + (by.insurance.amount ?? 0);
    expect(reimburse).toBeLessThanOrEqual(250);
    expect(check.body.out_of_pocket).toBe(250 - reimburse);
    // medical is covered by both company and insurance: company-first fills 250, insurance 0
    expect(by.company.amount).toBe(250);
    expect(by.insurance.amount).toBe(0);
  });
});

describe("issue 6: shared relief groups", () => {
  it("dental and vaccination consume one shared RM9,000 group", async () => {
    await resultsOf(await receiptOf(450)); // dental: tax 150 after company pays 300
    await resultsOf(await receiptOf(250, "vaccination")); // no company/insurance cover: tax 250

    const b = await call("GET", "/api/balances");
    const group = b.body.tax.find(
      (t: any) => ["medical", "dental", "vaccination"].every((c) => t.categories.includes(c))
    );
    expect(group).toBeDefined();
    expect(group.used).toBe(400);
    expect(group.remaining).toBe(9000 - 400);
    expect(b.body.tax).toHaveLength(3); // medical group, optical, wellness
  });
});

describe("issue 7: validation", () => {
  it("unknown filename is rejected, not fabricated", async () => {
    const res = await uploadReceipt("random-photo.png");
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/could not be read/i);
  });

  it("invalid calendar date rejected", async () => {
    const up = await uploadReceipt();
    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { date: "2026-99-99" });
    expect(res.status).toBe(400);
  });

  it("null/zero/negative/NaN amounts rejected", async () => {
    const up = await uploadReceipt();
    for (const bad of [null, 0, -5, "abc"]) {
      const res = await call("PATCH", `/api/receipts/${up.body.id}`, { amount: bad });
      expect(res.status).toBe(400);
    }
  });

  it("unknown patient rejected on upload", async () => {
    const res = await uploadReceipt("dental-receipt.png", "Stranger");
    expect(res.status).toBe(400);
  });

  it("invalid category rejected on PATCH", async () => {
    const up = await uploadReceipt();
    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { category: "cosmetic" });
    expect(res.status).toBe(400);
  });

  it("non-image upload rejected by the file filter", async () => {
    const form = new FormData();
    form.append("image", new Blob([Buffer.from("text")], { type: "text/plain" }), "notes.txt");
    form.append("patient", "Aina Rahman");
    const res = await call("POST", "/api/receipts", undefined, form);
    expect(res.status).toBe(400);
  });
});

describe("claim lifecycle", () => {
  it("pending → paid is rejected; only pending → submitted is allowed", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const claims = await call("GET", "/api/claims");
    const c = claims.body[0];
    const res = await call("PATCH", `/api/claims/${c.id}`, { status: "paid" });
    expect(res.status).toBe(409);
  });

  it("deleting a receipt with submitted claims is blocked", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });
    const res = await call("DELETE", `/api/receipts/${up.body.id}`);
    expect(res.status).toBe(409);
  });
});

describe("profile PUT", () => {
  it("validates employer and plan against seeded rules", async () => {
    const res = await call("PUT", "/api/profile", {
      name: "Aina Rahman",
      employer: "Unknown Corp",
      insurance_plan: "MyHealth Plus",
      family_members: ["Aina Rahman"],
    });
    expect(res.status).toBe(400);
  });

  it("requires all fields (PUT is a full replacement)", async () => {
    const res = await call("PUT", "/api/profile", { name: "Aina Rahman" });
    expect(res.status).toBe(400);
  });
});

describe("saved result cards", () => {
  it("GET receipt returns persisted check results", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const detail = await call("GET", `/api/receipts/${up.body.id}`);
    expect(detail.body.check).not.toBeNull();
    const by = Object.fromEntries(detail.body.check.results.map((r: any) => [r.channel, r]));
    expect(by.company.status).toBe("claimable");
    expect(detail.body.check.out_of_pocket).toBe(0);
  });

  it("result card reflects the latest recheck after a correction", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 50 });
    await checkReceipt(up.body.id);
    const detail = await call("GET", `/api/receipts/${up.body.id}`);
    const by = Object.fromEntries(detail.body.check.results.map((r: any) => [r.channel, r]));
    expect(by.company.amount).toBe(50);
  });
});

describe("reminders", () => {
  it("pending claims produce deadline reminders", async () => {
    await resultsOf(await receiptOf(450)); // leaves RM150 for tax, so both reminders fire
    const reminders = await call("GET", "/api/reminders");
    const types = reminders.body.map((r: any) => r.title);
    expect(types.some((t: string) => t.includes("company claims"))).toBe(true);
    expect(types.some((t: string) => t.includes("tax-relief"))).toBe(true);
  });
});
