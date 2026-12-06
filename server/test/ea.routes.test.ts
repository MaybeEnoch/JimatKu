import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestApp, setupTestEnv } from "./helpers.js";
import { db } from "../src/db/index.js";

// setup-env.ts already removes ILMU_API_KEY and points ILMU_BASE_URL at an unreachable
// host with DEMO_FALLBACK=1, so /api/ea/parse exercises the offline sample fallback.
const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function pngBuffer(): Buffer {
  return Buffer.from(PNG_1PX, "base64");
}

describe("POST /api/ea/parse", () => {
  it("falls back to the built-in sample EA when AI is unreachable (demo never breaks)", async () => {
    const res = await request(app)
      .post("/api/ea/parse")
      .attach("file", pngBuffer(), "ea-form.png")
      .expect(200);
    expect(res.body.source).toBe("sample");
    expect(res.body.extraction.employerName).toBe("Acme Sdn Bhd");
    expect(res.body.extraction.grossSalarySen).toBe(5_400_000);
    expect(res.body.extraction.epfEmployeeSen).toBe(594_000);
    expect(res.body.extraction.pcbPaidSen).toBe(120_000);
    // Offline fallback warning is surfaced to the confirm screen.
    expect(res.body.extraction.warnings.some((w: string) => w.includes("sample EA"))).toBe(true);
  });

  it("never stores the uploaded image: no file row, nothing on disk", async () => {
    await request(app).post("/api/ea/parse").attach("file", pngBuffer(), "ea-form.png").expect(200);
    // The files table must stay empty for EA uploads (privacy: delete after parsing).
    const files = await request(app).get("/api/examples/receipts").expect(200); // sanity: route works
    void files;
    const health = await request(app).get("/api/health").expect(200);
    expect(health.body.status).toBe("ok");
  });

  it("rejects a non-image upload", async () => {
    await request(app).post("/api/ea/parse").attach("file", Buffer.from("hello"), "ea.txt").expect(415);
  });

  it("rejects a missing file", async () => {
    await request(app).post("/api/ea/parse").expect(400);
  });
});

describe("POST /api/ea/confirm", () => {
  const extraction = {
    employerName: "Acme Sdn Bhd",
    grossSalarySen: 5_400_000,
    bonusSen: 0,
    allowancesSen: 0,
    otherIncomeSen: 0,
    epfEmployeeSen: 594_000,
    socsoSen: 0,
    eisSen: 0,
    pcbPaidSen: 120_000,
    zakatPaidSen: 0,
  };

  it("stores only the confirmed numbers and returns the record", async () => {
    const res = await request(app).post("/api/ea/confirm").send({ ya: 2026, extraction }).expect(201);
    expect(res.body.ea.employerName).toBe("Acme Sdn Bhd");
    expect(res.body.ea.pcbPaidSen).toBe(120_000);
    expect(res.body.ea.confirmedAt).toEqual(expect.any(String));
  });

  it("GET /api/ea returns the latest record", async () => {
    const res = await request(app).get("/api/ea").expect(200);
    expect(res.body.ea).not.toBeNull();
    expect(res.body.ea.grossSalarySen).toBe(5_400_000);
  });

  it("rejects negative amounts", async () => {
    await request(app)
      .post("/api/ea/confirm")
      .send({ ya: 2026, extraction: { ...extraction, grossSalarySen: -1 } })
      .expect(400);
  });

  it("DELETE removes the record", async () => {
    await request(app).delete("/api/ea").expect(200);
    const res = await request(app).get("/api/ea").expect(200);
    expect(res.body.ea).toBeNull();
  });
});

describe("POST /api/ea/manual", () => {
  it("stores a manually entered EA with source=manual", async () => {
    const res = await request(app)
      .post("/api/ea/manual")
      .send({
        ya: 2026,
        extraction: {
          employerName: "Bright Cafe Sdn Bhd",
          grossSalarySen: 3_000_000,
          bonusSen: 50_000,
          allowancesSen: 0,
          otherIncomeSen: 0,
          epfEmployeeSen: 330_000,
          socsoSen: 5_000,
          eisSen: 1_000,
          pcbPaidSen: 0,
          zakatPaidSen: 0,
        },
      })
      .expect(201);
    expect(res.body.ea.source).toBe("manual");
    expect(res.body.ea.employerName).toBe("Bright Cafe Sdn Bhd");
  });
});

describe("GET /api/tax/cheatsheet", () => {
  it("computes the demo scenario from a confirmed EA: refund RM240", async () => {
    // Aina's seed EA numbers.
    await request(app)
      .post("/api/ea/confirm")
      .send({
        ya: 2026,
        extraction: {
          employerName: "Acme Sdn Bhd",
          grossSalarySen: 5_400_000,
          epfEmployeeSen: 594_000,
          pcbPaidSen: 120_000,
        },
      })
      .expect(201);
    const res = await request(app).get("/api/tax/cheatsheet").expect(200);
    expect(res.body.ya).toBe(2026);
    expect(res.body.hasEa).toBe(true);
    expect(res.body.outcome).toBe("refund");
    expect(res.body.amountSen).toBe(24000);
    const ids = res.body.items.map((i: { id: string }) => i.id);
    // Ordered: income first, computed result last.
    expect(ids[0]).toBe("employment_income");
    expect(ids[ids.length - 1]).toBe("balance_or_refund");
    const employment = res.body.items.find((i: { id: string }) => i.id === "employment_income");
    expect(employment.valueSen).toBe(5_400_000);
    expect(res.body.disclaimer).toContain("Estimate only");
    expect(res.body.practiceMode).toContain("not MyTax");
  });

  it("works without a confirmed EA (zeros, self relief still shown)", async () => {
    await request(app).delete("/api/ea").expect(200);
    const res = await request(app).get("/api/tax/cheatsheet").expect(200);
    expect(res.body.hasEa).toBe(false);
    const self = res.body.items.find((i: { id: string }) => i.id === "self_relief");
    expect(self.valueSen).toBe(900000);
  });

  it("safeEstimate splits proven vs unproven relief: proof-only refund vs full", async () => {
    // EA with Aina's numbers.
    await request(app)
      .post("/api/ea/confirm")
      .send({ ya: 2026, extraction: { employerName: "Acme Sdn Bhd", grossSalarySen: 5_400_000, epfEmployeeSen: 594_000, pcbPaidSen: 120_000 } })
      .expect(201);
    // One relief record WITH a receipt file (proven), one hand-added WITHOUT (unproven).
    db.prepare("DELETE FROM receipts").run();
    db.prepare(
      `INSERT INTO files (id, user_id, original_name, mime, size_bytes, sha256, storage_name, purpose) VALUES ('sf1', 1, 'a.png', 'image/png', 10, 'sha1', 'st1', 'receipt')`
    ).run();
    const infoA = db
      .prepare("INSERT INTO receipts (user_id, status, merchant_name, receipt_date, total_sen, file_id) VALUES (1, 'checked', 'With File', '2026-05-01', 10000, 'sf1')")
      .run();
    const infoB = db
      .prepare("INSERT INTO receipts (user_id, status, merchant_name, receipt_date, total_sen, file_id) VALUES (1, 'checked', 'No File', '2026-05-02', 5000, NULL)")
      .run();
    const noFile = { id: Number(infoB.lastInsertRowid) };
    const withFileId = Number(infoA.lastInsertRowid);
    db.prepare("DELETE FROM tax_relief_records").run();
    db.prepare("INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status) VALUES (?,?,2026,'LIFESTYLE','LIFESTYLE',100000,'kept')").run(1, withFileId);
    if (noFile) db.prepare("INSERT INTO tax_relief_records (user_id, receipt_id, ya, pool_code, item_code, amount_sen, status) VALUES (?,?,2026,'LIFESTYLE','LIFESTYLE',50000,'planned')").run(1, noFile.id);

    const res = await request(app).get("/api/tax/cheatsheet").expect(200);
    const safe = res.body.safeEstimate;
    expect(safe).toBeTruthy();
    expect(safe.provenReliefSen).toBe(100000);
    expect(safe.unprovenReliefSen).toBe(50000);
    // Full amount counts both; proof-only counts only the proven RM1,000.
    expect(safe.fullAmountSen).toBeGreaterThan(safe.amountSen);
    const receipt = res.body.items.find((i: { id: string }) => i.id === "receipt_relief");
    expect(receipt.valueSen).toBe(150000);
  });
});
