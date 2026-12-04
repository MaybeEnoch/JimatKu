import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp } from "./helpers.js";
import { activateVersion, getActiveVersion, insertDraftVersion } from "../src/services/policyStore.js";
import type { CompanyPolicy } from "../src/config/policyTypes.js";
import { confirm, example, uploadOne } from "./receiptApi.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

describe("company_first coordination", () => {
  it("GP receipt 02: company RM60 (non-panel cap), insurance RM16, out of pocket RM4", async () => {
    const company = structuredClone(getActiveVersion("company")!.config) as CompanyPolicy;
    company.coordination = "company_first";
    const draft = insertDraftVersion("company", company, "manual");
    activateVersion("company", draft.id);

    const id = await uploadOne(app, example("02-gp-clinic-danish-fever.png"));
    const result = await confirm(app, id);
    expect(result.order).toEqual(["company", "insurance", "tax"]);
    expect(result.channels.company).toMatchObject({ status: "claimable", amountSen: 6000 });
    expect(result.channels.insurance).toMatchObject({ status: "claimable", amountSen: 1600 });
    expect(result.outOfPocketSen).toBe(400);
  });
});
