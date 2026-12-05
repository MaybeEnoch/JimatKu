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
  // Uploads go to the disposable DB dir, not the source tree.
  process.env.JIMATKU_UPLOAD_DIR = path.join(dbDir, "uploads");
  const vi = await import("vitest");
  vi.vi.resetModules();
  const { createApp } = await import("../src/app.js");
  const { db } = await import("../src/db/index.js");
  const { seedIfEmpty } = await import("../src/db/seed.js");
  const { DEMO_PERIOD } = await import("../src/db/seed.js");
  app = createApp();

  // Full state restoration: receipts/claims/checks AND any mutated
  // profile/rules, then re-seed the canonical demo data.
  resetDb = () => {
    const wipe = db.transaction(() => {
      db.exec(`
        DELETE FROM claims;
        DELETE FROM receipt_checks;
        DELETE FROM receipts;
        DELETE FROM relief_rules;
        DELETE FROM insurance;
        DELETE FROM benefits;
        DELETE FROM users;
        DELETE FROM sqlite_sequence WHERE name IN ('users','benefits','insurance','relief_rules','receipts','claims');
      `);
    });
    wipe();
    seedIfEmpty();
    void DEMO_PERIOD;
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
  const { db } = await import("../src/db/index.js");
  db.close();
  // Windows may still hold the WAL file briefly; retries avoid EPERM on cleanup.
  for (let i = 0; i < 3; i++) {
    try {
      fs.rmSync(dbDir, { recursive: true, force: true });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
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
    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { category: "spa" });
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

// ===== Second-review findings =====

describe("review 2, finding 1: obsolete inactive claims cannot be reactivated", () => {
  it("submitting a claim invalidated by a correction is rejected (409)", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const original = await companyClaimFor(up.body.id); // RM180 pending

    // Correct the receipt: original pending claim is deactivated, recheck creates RM50.
    await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 50 });
    await checkReceipt(up.body.id);

    // Submitting the obsolete RM180 row must fail, not double-book.
    const res = await call("PATCH", `/api/claims/${original.id}`, { status: "submitted" });
    expect(res.status).toBe(409);

    // Dental usage stays RM50, not RM230.
    expect((await dentalBalance()).used).toBe(50);
  });
});

describe("review 2, finding 2: rechecks respect committed amounts", () => {
  it("recheck after freeing another receipt keeps insurance commitment intact", async () => {
    // A: RM250 medical — company 250.
    const upA = await uploadReceipt("medical-receipt.png");
    await checkReceipt(upA.body.id);
    // B: RM1000 medical — company has 550 left, insurance fills 450.
    const upB = await uploadReceipt("medical-receipt.png");
    // patch B to RM1000 via correction then check
    await call("PATCH", `/api/receipts/${upB.body.id}`, { amount: 1000 });
    const checkB = await checkReceipt(upB.body.id);
    const byB = Object.fromEntries(checkB.body.results.map((r: any) => [r.channel, r]));
    expect(byB.company.amount).toBe(550);
    expect(byB.insurance.amount).toBe(450);

    // Commit B's insurance claim.
    const claimsB = await call("GET", "/api/claims?history=1");
    const bInsurance = claimsB.body.find(
      (c: any) => c.receipt_id === upB.body.id && c.channel === "insurance"
    );
    await call("PATCH", `/api/claims/${bInsurance.id}`, { status: "submitted" });

    // Delete A (frees company allocation) and recheck B.
    await call("DELETE", `/api/receipts/${upA.body.id}`);
    const recheck = await checkReceipt(upB.body.id);
    const by = Object.fromEntries(recheck.body.results.map((r: any) => [r.channel, r]));

    // Committed insurance 450 is immutable; company may only take the
    // residual 550. The response must match persisted claims.
    expect(by.insurance.amount).toBe(450);
    expect(by.company.amount).toBe(550);
    expect(recheck.body.out_of_pocket).toBe(0);

    // Invariant: recorded reimbursement never exceeds the RM1,000 receipt.
    const rows = await call("GET", "/api/claims?history=1");
    const bRows = rows.body.filter(
      (c: any) => c.receipt_id === upB.body.id && c.channel !== "tax" && c.is_active !== false
    );
    const total = bRows
      .filter((c: any) => ["pending", "submitted", "paid"].includes(c.status))
      .reduce((s: number, c: any) => s + c.amount, 0);
    expect(total).toBeLessThanOrEqual(1000);
  });
});

describe("review 2, finding 4: saved result cards invalidated by edits", () => {
  it("PATCH amount clears the stale saved check", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 50 });
    const detail = await call("GET", `/api/receipts/${up.body.id}`);
    expect(detail.body.check).toBeNull();
  });
});

describe("review 2, finding 6: insurance remaining reflects final allocation", () => {
  it("company-covered medical shows the untouched insurance balance", async () => {
    const up = await uploadReceipt("medical-receipt.png");
    const check = await checkReceipt(up.body.id);
    const by = Object.fromEntries(check.body.results.map((r: any) => [r.channel, r]));
    expect(by.company.amount).toBe(250); // company-first
    expect(by.insurance.amount).toBe(0);
    expect(by.insurance.remaining).toBe(5000); // untouched, not 4750
  });
});

describe("review 2, finding 7: out-of-pocket estimate flag from claim statuses", () => {
  it("fully covered receipt still flagged as estimate while pending", async () => {
    const up = await uploadReceipt();
    const check = await checkReceipt(up.body.id);
    expect(check.body.out_of_pocket).toBe(0);
    expect(check.body.out_of_pocket_is_estimate).toBe(true); // pending reimbursements
  });

  it("flag clears after submission, unchanged recheck stays definitive", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });
    const recheck = await checkReceipt(up.body.id);
    expect(recheck.body.out_of_pocket_is_estimate).toBe(false);
  });

  it("partially covered optical: estimate true on first check and on unchanged recheck", async () => {
    const up = await uploadReceipt("optical-receipt.png");
    const first = await checkReceipt(up.body.id);
    expect(first.body.out_of_pocket_is_estimate).toBe(true);
    const second = await checkReceipt(up.body.id);
    expect(second.body.out_of_pocket_is_estimate).toBe(true); // still pending
  });
});

describe("review 2, finding 8: strict validation without coercion", () => {
  it("2026-02-31 (impossible date) rejected from parsing output", async () => {
    // The mock fixture path can't produce this; test the validator directly.
    const { validateParsed } = await import("../src/parsers/index.js");
    expect(() => validateParsed({ merchant: "X", amount: 10, date: "2026-02-31", category: "dental", confidence: 0.9 })).toThrow();
    expect(() => validateParsed({ merchant: "X", amount: 10, date: "2026-02-28", category: "dental", confidence: 0.9 })).not.toThrow();
  });

  it("rmToSen rejects booleans, arrays, sub-sen values; accepts decimal strings", async () => {
    const { rmToSen } = await import("../src/util.js");
    expect(() => rmToSen(true)).toThrow();
    expect(() => rmToSen([180])).toThrow();
    expect(() => rmToSen(0.001)).toThrow();
    expect(rmToSen("180.50")).toBe(18050);
    expect(rmToSen(180.5)).toBe(18050);
    expect(() => rmToSen("18.0.1")).toThrow();
  });
});

describe("review 2, finding 9: patient edits", () => {
  it("PATCH patient to a non-member is rejected", async () => {
    const up = await uploadReceipt();
    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { patient: "Stranger" });
    expect(res.status).toBe(400);
  });

  it("patient edits blocked after submission like financial edits", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });
    const res = await call("PATCH", `/api/receipts/${up.body.id}`, { patient: "Danish (son)" });
    expect(res.status).toBe(409);
  });
});

describe("review 2, finding 10: rejected claims visible in history", () => {
  it("?history=1 includes rejected rows with is_active metadata", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "rejected" });

    const active = await call("GET", "/api/claims");
    expect(active.body.some((x: any) => x.id === c.id)).toBe(false);

    const history = await call("GET", "/api/claims?history=1");
    const rejected = history.body.find((x: any) => x.id === c.id);
    expect(rejected).toBeDefined();
    expect(rejected.is_active).toBe(false);
    expect(rejected.status).toBe("rejected");
  });
});

describe("review 2, finding 5: insurance usage is period-scoped", () => {
  it("previous-year insurance claim does not consume the current view", async () => {
    const up = await uploadReceipt("medical-receipt.png");
    await call("PATCH", `/api/receipts/${up.body.id}`, { date: "2025-12-04" });
    const check = await checkReceipt(up.body.id);
    const by = Object.fromEntries(check.body.results.map((r: any) => [r.channel, r]));
    // 2025 period has no seeded rules → not covered; no insurance usage leaks to 2026.
    const balances = await call("GET", "/api/balances");
    const medicalIns = balances.body.insurance.find((b: any) => b.category === "medical");
    expect(medicalIns.used).toBe(0);
  });
});

describe("review 2, findings 3+12: schema handling", () => {
  it("initSchema works on a fresh directory (reset path)", async () => {
    const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), "jimatku-fresh-"));
    process.env.JIMATKU_DB_DIR = freshDir;
    const vi = await import("vitest");
    vi.vi.resetModules();
    const { initSchema } = await import("../src/db/index.js");
    expect(() => initSchema()).not.toThrow();
    const { db } = await import("../src/db/index.js");
    db.close();
    fs.rmSync(freshDir, { recursive: true, force: true });
    // Restore the suite's DB binding for later tests.
    process.env.JIMATKU_DB_DIR = dbDir;
  });

  it("a v1-schema database is archived and recreated, not crashed", async () => {
    const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), "jimatku-v1-"));
    // Create the v1 database BEFORE resetting modules (CJS default export binding).
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const Database = require("better-sqlite3") as typeof import("better-sqlite3").default;
    const old = new Database(path.join(oldDir, "jimatku.sqlite"));
    old.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, employer TEXT, insurance_plan TEXT, family_members TEXT);
      CREATE TABLE claims (id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id INTEGER, channel TEXT, status TEXT, amount REAL, created_at TEXT);
    `);
    old.prepare("INSERT INTO claims (receipt_id, channel, status, amount, created_at) VALUES (1, 'company', 'paid', 180, '2026-01-01')").run();
    old.close();

    process.env.JIMATKU_DB_DIR = oldDir;
    const vi = await import("vitest");
    vi.vi.resetModules();
    const { initSchema, db } = await import("../src/db/index.js");
    expect(() => initSchema()).not.toThrow();
    const users = db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
    expect(users.n).toBe(0); // fresh schema, no users until seeding
    const backup = new Database(path.join(oldDir, "jimatku-v1-backup.sqlite"));
    const archived = backup.prepare("SELECT COUNT(*) AS n FROM claims_v1").get() as { n: number };
    expect(archived.n).toBe(1); // old data preserved in the archive
    backup.close();
    db.close();
    fs.rmSync(oldDir, { recursive: true, force: true });
    process.env.JIMATKU_DB_DIR = dbDir;
  });
});

describe("task 3: line items, checked per category group", () => {
  const putItems = (id: string, items: { description: string; amount: number; category: string }[]) =>
    call("PUT", `/api/receipts/${id}/items`, { items });

  const group = (check: any, category: string) => {
    const g = check.groups.find((x: any) => x.category === category);
    return { ...g, by: Object.fromEntries(g.results.map((r: any) => [r.channel, r])) };
  };

  it("upload returns one line item, no warnings, and the photo can be fetched", async () => {
    const up = await uploadReceipt();
    expect(up.body.items).toEqual([
      { description: "Taming Sari Dental Clinic", amount: 180, category: "dental", confidence: 0.97 },
    ]);
    expect(up.body.warnings).toEqual([]);
    const img = await fetch(`${baseUrl}/api/receipts/${up.body.id}/image`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toMatch(/^image\/png/);
  });

  it("split receipt: scaling is paid as dental, whitening (cosmetic) gets nothing", async () => {
    const up = await uploadReceipt();
    const put = await putItems(up.body.id, [
      { description: "Scaling", amount: 180, category: "dental" },
      { description: "Whitening", amount: 350, category: "cosmetic" },
    ]);
    expect(put.status).toBe(200);
    expect(put.body.warnings[0]).toMatch(/add up to RM530\.00 but the receipt total is RM180\.00/);

    const check = (await checkReceipt(up.body.id)).body;
    const dental = group(check, "dental");
    const cosmetic = group(check, "cosmetic");
    expect(dental.by.company).toMatchObject({ status: "claimable", amount: 180, remaining: 120 });
    expect(cosmetic.by.company).toMatchObject({ status: "not_covered", amount: 0 });
    expect(cosmetic.by.insurance.amount).toBe(0);
    expect(cosmetic.by.tax).toMatchObject({ status: "not_eligible", amount: 0 });
    expect(cosmetic.out_of_pocket).toBe(350);

    // Top-level results stay one card per channel: totals across groups.
    const by = Object.fromEntries(check.results.map((r: any) => [r.channel, r]));
    expect(by.company).toMatchObject({ status: "claimable", amount: 180, remaining: null });
    expect(check.out_of_pocket).toBe(350);

    const claims = (await call("GET", "/api/claims")).body.filter((c: any) => c.receipt_id === up.body.id);
    expect(claims.map((c: any) => [c.channel, c.category])).toEqual([["company", "dental"]]);
  });

  it("groups on one receipt share a tax pool: a later group gets only what is left", async () => {
    const up = await uploadReceipt();
    await putItems(up.body.id, [
      { description: "Vaccine course", amount: 8900, category: "vaccination" },
      { description: "Filling", amount: 450, category: "dental" },
    ]);
    const check = (await checkReceipt(up.body.id)).body;
    expect(group(check, "vaccination").by.tax.amount).toBe(8900);
    expect(group(check, "dental").by.company.amount).toBe(300);
    expect(group(check, "dental").by.tax.amount).toBe(100); // RM9,000 pool − 8,900 = 100, not 150

    const again = (await checkReceipt(up.body.id)).body; // recheck: no double-counting
    expect(group(again, "dental").by.tax.amount).toBe(100);
    const pool = (await call("GET", "/api/balances")).body.tax.find((t: any) => t.categories.includes("dental"));
    expect(pool.used).toBe(9000);
  });

  it("replacing items invalidates pending claims and the saved result card", async () => {
    const id = await receiptOf(450);
    await checkReceipt(id);
    expect((await dentalBalance()).used).toBe(300);

    await putItems(id, [{ description: "Whitening", amount: 450, category: "cosmetic" }]);
    expect((await dentalBalance()).used).toBe(0);
    const detail = (await call("GET", `/api/receipts/${id}`)).body;
    expect(detail.check).toBeNull();
    expect(detail.category).toBe("cosmetic");
  });

  it("line items cannot change once a claim is submitted", async () => {
    const up = await uploadReceipt();
    await checkReceipt(up.body.id);
    const c = await companyClaimFor(up.body.id);
    await call("PATCH", `/api/claims/${c.id}`, { status: "submitted" });
    const res = await putItems(up.body.id, [{ description: "Scaling", amount: 100, category: "dental" }]);
    expect(res.status).toBe(409);
  });

  it("multi-line receipts: PATCH category is refused, PATCH amount corrects only the printed total", async () => {
    const up = await uploadReceipt();
    await putItems(up.body.id, [
      { description: "Scaling", amount: 180, category: "dental" },
      { description: "Whitening", amount: 350, category: "cosmetic" },
    ]);
    expect((await call("PATCH", `/api/receipts/${up.body.id}`, { category: "dental" })).status).toBe(409);
    const fixed = await call("PATCH", `/api/receipts/${up.body.id}`, { amount: 530 });
    expect(fixed.body.amount).toBe(530);
    expect(fixed.body.items.map((i: any) => i.amount)).toEqual([180, 350]);
    expect(fixed.body.warnings).toEqual([]);
  });

  it("invalid line items are rejected", async () => {
    const up = await uploadReceipt();
    for (const items of [[], [{ description: "Spa", amount: 50, category: "spa" }], [{ description: "", amount: 50, category: "dental" }], [{ description: "Scaling", amount: -5, category: "dental" }]]) {
      expect((await putItems(up.body.id, items as any)).status).toBe(400);
    }
  });
});

describe("task 4: v2 demo receipts", () => {
  const byChannel = (results: any[]) => Object.fromEntries(results.map((r: any) => [r.channel, r]));

  it("one-click RM450 demo: company RM300, insurance RM0, tax relief RM150", async () => {
    const up = await uploadReceipt("dental-receipt-v2.png");
    expect(up.status).toBe(201);
    expect(up.body.items.map((i: any) => [i.description, i.amount, i.category])).toEqual([
      ["Scaling", 180, "dental"],
      ["Filling", 270, "dental"],
    ]);
    expect(up.body.warnings).toEqual([]);
    expect(up.body.needs_review).toBe(false);

    const check = (await checkReceipt(up.body.id)).body;
    const by = byChannel(check.results);
    expect(by.company).toMatchObject({ status: "claimable", amount: 300, remaining: 0 });
    expect(by.insurance).toMatchObject({ status: "not_covered", amount: 0 });
    expect(by.tax).toMatchObject({ status: "eligible", amount: 150 });
    expect(check.out_of_pocket).toBe(150);
  });

  it("split demo after it: whitening gets nothing, scaling's RM180 goes to tax (dental relief RM330)", async () => {
    await checkReceipt((await uploadReceipt("dental-receipt-v2.png")).body.id);
    const up = await uploadReceipt("dental-whitening-receipt.png");
    const check = (await checkReceipt(up.body.id)).body;

    const dental = byChannel(check.groups.find((g: any) => g.category === "dental").results);
    const cosmetic = byChannel(check.groups.find((g: any) => g.category === "cosmetic").results);
    expect(dental.company).toMatchObject({ status: "limit_reached", amount: 0 });
    expect(dental.tax).toMatchObject({ status: "eligible", amount: 180 });
    expect([cosmetic.company.amount, cosmetic.insurance.amount, cosmetic.tax.amount]).toEqual([0, 0, 0]);
    expect(check.out_of_pocket).toBe(530);

    const pool = (await call("GET", "/api/balances")).body.tax.find((t: any) => t.categories.includes("dental"));
    expect(pool.sublimits[0]).toMatchObject({ category: "dental", used: 330, remaining: 670 });
  });
});

describe("review form on a multi-line receipt", () => {
  it("saving the form with the category unchanged works; changing it is refused", async () => {
    const up = await uploadReceipt("dental-receipt-v2.png");
    const form = { merchant: "Taming Sari Dental", amount: 450, category: "dental", patient: "Aina Rahman", date: "2026-12-03" };
    const saved = await call("PATCH", `/api/receipts/${up.body.id}`, form);
    expect(saved.status).toBe(200);
    expect(saved.body.date).toBe("2026-12-03");
    expect((await call("PATCH", `/api/receipts/${up.body.id}`, { ...form, category: "medical" })).status).toBe(409);
  });
});
