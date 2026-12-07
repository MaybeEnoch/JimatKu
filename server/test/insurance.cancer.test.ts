import { afterAll, beforeEach, expect, it } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";
import { resetDatabase } from "../src/scripts/reset.js";
import { confirm, manualReceipt, memberId } from "./receiptApi.js";
import { db } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrations.js";
import { getActiveVersion, getVersion } from "../src/services/policyStore.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);
beforeEach(() => resetDatabase());

it.each([false, true])("requires specific cancer evidence for cancer coverage (confirmed: %s)", async (cancer) => {
  const id = await manualReceipt(app, { date: "2026-11-20", memberId: memberId("Aina"), expenseType: "specialist_consultation", amountSen: 500000 });
  expect((await testRequest(app).patch(`/api/receipts/${id}`).send({
    diagnosis: cancer ? "Cancer treatment" : "Chronic renal failure",
    lineItems: [{ description: "Specialist consultation", quantity: 1, unitPriceSen: 500000, amountSen: 500000, expenseType: "specialist_consultation", flags: { seriousDisease: true, cancerTreatment: cancer } }],
  })).status).toBe(200);
  const result = await confirm(app, id);
  expect(result.insurancePaysSen).toBe(cancer ? 500000 : 24000);
  expect(result.channels.insurance.benefitId).toBe(cancer ? "outpatient_cancer" : "opd_specialist");
});

it("upgrades existing active policies without changing archived claim snapshots", async () => {
  const old = getActiveVersion("insurance")!;
  const config = old.config;
  config.benefits.find(b => b.id === "outpatient_cancer")!.requires = { seriousDisease: true };
  db.prepare("UPDATE policy_versions SET config_json = ? WHERE id = ?").run(JSON.stringify(config), old.id);
  // Force-re-run of migration 8: deleting only its row is not enough once later
  // migrations exist (the runner uses MAX(version)); remove 8 and everything after.
  db.prepare("DELETE FROM schema_version WHERE version >= 8").run();
  runMigrations(db);
  const corrected = getActiveVersion("insurance")!;
  expect(corrected.id).not.toBe(old.id);
  expect(corrected.config.benefits.find(b => b.id === "outpatient_cancer")!.requires).toEqual({ cancerTreatment: true });
  expect(getVersion("insurance", old.id)!.config.benefits.find(b => b.id === "outpatient_cancer")!.requires).toEqual({ seriousDisease: true });
  runMigrations(db);
  expect(getActiveVersion("insurance")!.id).toBe(corrected.id);
  expect((await testRequest(app).post(`/api/policies/insurance/versions/${old.id}/activate`)).status).toBe(422);
});
