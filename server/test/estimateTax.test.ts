import { describe, expect, it } from "vitest";
import { estimateTax, marginalBandOf, taxByBand } from "../src/engine/estimateTax.js";
import { getTaxFacts } from "../src/config/taxFacts.js";

const facts = getTaxFacts();
if (!facts) throw new Error("tax_facts.json failed to load");

/** Aina's seed scenario: no EPF/PCB unless stated; income only. */
const baseInputs = (incomeSen: number) => ({
  employmentIncomeSen: incomeSen,
  epfSen: 0,
  socsoEisSen: 0,
  lifeInsuranceSen: 0,
  receiptReliefSen: 0,
  pcbPaidSen: 0,
  zakatPaidSen: 0,
});

describe("taxByBand", () => {
  it("charges 0 below 5,000 and at the exact 5,000 boundary", () => {
    expect(taxByBand(facts.bands, 0).length).toBe(0);
    expect(taxByBand(facts.bands, 500000).map((b) => b.taxSen).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("applies 1% only above the 5,000 boundary (20,000 → 150)", () => {
    const bands = taxByBand(facts.bands, 2000000);
    expect(bands).toEqual([
      { fromSen: 0, toSen: 500000, ratePercent: 0, taxableSen: 500000, taxSen: 0 },
      { fromSen: 500001, toSen: 2000000, ratePercent: 1, taxableSen: 1500000, taxSen: 15000 },
    ]);
  });

  it("returns the marginal band of an income exactly at a boundary", () => {
    expect(marginalBandOf(facts.bands, 3500000)?.ratePercent).toBe(3);
    expect(marginalBandOf(facts.bands, 3500001)?.ratePercent).toBe(6);
  });
});

describe("estimateTax — proposal section 11 fixtures", () => {
  // The fixtures are tax computed by running the seed band table on the CHARGEABLE income.
  // Feed employment income = fixture + self relief so chargeable lands exactly on the fixture.
  const cases: [number, number][] = [
    [0, 0],
    [5000, 0],
    [20000, 150],
    [28000, 390],
    [35000, 600],
    [40850, 951],
    [41000, 960],
    [50000, 1500],
    [70000, 3700],
    [100000, 9400],
  ];
  for (const [chargeable, expectedTax] of cases) {
    it(`chargeable RM${chargeable.toLocaleString()} → tax RM${expectedTax}`, () => {
      const r = estimateTax(facts, { ...baseInputs(0), employmentIncomeSen: chargeable * 100 + facts.reliefSelfSen });
      expect(r.chargeableIncomeSen).toBe(chargeable * 100);
      expect(r.taxBeforeRebateSen).toBe(expectedTax * 100);
      // Fixtures are pre-rebate; the seed rebate applies only when chargeable ≤ 35,000.
      const rebate = chargeable <= 35000 ? Math.min(facts.rebateSen, expectedTax * 100) : 0;
      expect(r.rebateSen).toBe(rebate);
      const after = expectedTax * 100 - rebate;
      expect(r.amountSen).toBe(after);
      expect(r.outcome).toBe(after === 0 ? "balanced" : "pay");
    });
  }

  it("rebate case: chargeable 28,000 → tax 390 − 400 rebate → 0", () => {
    // income 37,000 → chargeable 28,000 (≤ 35,000) → 390 tax, rebate 400 (capped at tax) → 0.
    const r = estimateTax(facts, baseInputs(37000 * 100));
    expect(r.chargeableIncomeSen).toBe(2800000);
    expect(r.taxBeforeRebateSen).toBe(39000);
    expect(r.rebateSen).toBe(39000); // capped at tax due
    expect(r.taxAfterRebateSen).toBe(0);
    expect(r.outcome).toBe("balanced");
  });
});

describe("estimateTax — demo scenario (Aina)", () => {
  it("RM54,000 gross, EPF 5,940, PCB 1,200 → chargeable 41,000, tax 960, refund 240", () => {
    const r = estimateTax(facts, {
      employmentIncomeSen: 5400000,
      epfSen: 594000,
      socsoEisSen: 0,
      lifeInsuranceSen: 0,
      receiptReliefSen: 0,
      pcbPaidSen: 120000,
      zakatPaidSen: 0,
    });
    expect(r.chargeableIncomeSen).toBe(4100000); // 54,000 − 9,000 − 4,000 EPF relief
    expect(r.taxAfterRebateSen).toBe(96000);
    expect(r.outcome).toBe("refund");
    expect(r.amountSen).toBe(24000); // RM240 refund
  });

  it("+RM150 dental relief → chargeable 40,850, tax 951, refund 249", () => {
    const r = estimateTax(facts, {
      employmentIncomeSen: 5400000,
      epfSen: 594000,
      socsoEisSen: 0,
      lifeInsuranceSen: 0,
      receiptReliefSen: 15000,
      pcbPaidSen: 120000,
      zakatPaidSen: 0,
    });
    expect(r.chargeableIncomeSen).toBe(4085000);
    expect(r.taxAfterRebateSen).toBe(95100);
    expect(r.outcome).toBe("refund");
    expect(r.amountSen).toBe(24900);
  });

  it("zakat credit is capped at tax due and never creates a refund", () => {
    // income 79,000 → chargeable 70,000 → tax 3,700; zakat RM5,000 capped at RM3,700.
    const r = estimateTax(facts, {
      ...baseInputs(7900000),
      zakatPaidSen: 500000,
      pcbPaidSen: 0,
    });
    expect(r.taxBeforeRebateSen).toBe(370000);
    expect(r.zakatCreditSen).toBe(370000);
    expect(r.outcome).toBe("balanced");
    expect(r.amountSen).toBe(0);
  });

  it("PCB overpayment creates a refund; zakat cannot enlarge it", () => {
    const r = estimateTax(facts, {
      ...baseInputs(5400000),
      epfSen: 594000,
      pcbPaidSen: 120000,
      zakatPaidSen: 50000,
    });
    // Tax 960; zakat credit 0? No: zakat 500 < 960 → credit 500, PCB 1,200 → refund 740.
    expect(r.zakatCreditSen).toBe(50000);
    expect(r.finalTaxSen).toBe(96000 - 50000 - 120000);
    expect(r.outcome).toBe("refund");
    expect(r.amountSen).toBe(74000);
  });

  it("EPF alone is relieved only up to the EPF cap, not the combined cap", () => {
    const r = estimateTax(facts, { ...baseInputs(6000000), epfSen: 2000000 });
    expect(r.reliefsSen).toBe(facts.reliefSelfSen + facts.reliefEpfCapSen);
  });

  it("EPF plus life insurance together is capped at the combined cap", () => {
    const r = estimateTax(facts, { ...baseInputs(6000000), epfSen: 400000, lifeInsuranceSen: 500000 });
    expect(r.reliefsSen).toBe(facts.reliefSelfSen + facts.reliefLifeEpfCombinedCapSen);
  });
});

it("caps life insurance independently when EPF is absent", () => {
  const r = estimateTax(facts!, { ...baseInputs(6000000), lifeInsuranceSen: 700000 });
  expect(r.reliefsSen).toBe(facts!.reliefSelfSen + facts!.reliefLifeCapSen);
});
