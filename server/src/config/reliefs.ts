import { readFileSync } from "node:fs";
import { z } from "zod";
import { env } from "./env.js";
import { isRealDate } from "../lib/dates.js";

const senAmount = z.number().int().min(0);

const reliefTableSchema = z.object({
  schemaVersion: z.number().int(),
  yearOfAssessment: z.number().int(),
  expensePeriod: z.object({ start: z.string(), end: z.string() }),
  verifiedAgainstLhdn: z.boolean(),
  disclaimer: z.string().min(1),
  sources: z.array(z.union([z.string(), z.object({ title: z.string(), url: z.string().optional() })])),
  rules: z.record(z.string(), z.string()).optional(),
  taxBands: z.object({
    note: z.string(),
    bands: z.array(
      z.object({
        fromSen: senAmount,
        toSen: senAmount.nullable(),
        ratePercent: z.number().min(0).max(100),
      })
    ),
  }),
  filing: z.record(z.string(), z.unknown()),
  pools: z.array(
    z.object({
      code: z.string().min(1),
      name: z.string().min(1),
      limitSen: senAmount,
      formField: z.string().nullable().optional(),
      relationships: z.array(z.string()).optional(),
      items: z.array(
        z.object({
          code: z.string().min(1),
          name: z.string().min(1),
          subLimitSen: senAmount.nullable(),
          expenseTypes: z.array(z.string()),
          excludedExpenseTypes: z.array(z.string()).optional(),
          needsReviewExpenseTypes: z.array(z.string()).optional(),
          relationships: z.array(z.string()).optional(),
          requires: z.record(z.string(), z.boolean()).optional(),
          childMaxAge: z.number().int().min(0).optional(),
          seriousDiseaseList: z.array(z.string()).optional(),
          conditions: z.array(z.string()).optional(),
        })
      ),
    })
  ),
  notReceiptBased: z.array(
    z.object({ code: z.string().optional(), name: z.string(), annualLimitSen: senAmount.optional(), limitSen: senAmount.optional(), note: z.string().optional() })
  ),
});

export type ReliefTable = z.infer<typeof reliefTableSchema>;
export type ReliefPool = ReliefTable["pools"][number];
export type ReliefItem = ReliefPool["items"][number];

function loadReliefTables(): Map<number, ReliefTable> {
  const tables = new Map<number, ReliefTable>();
  try {
    const raw = JSON.parse(
      readFileSync(new URL("./defaults/lhdn-reliefs-ya2026.json", import.meta.url), "utf8")
    );
    const table = reliefTableSchema.parse(raw);
    tables.set(table.yearOfAssessment, table);
  } catch (err) {
    console.error("failed to load LHDN relief table:", err instanceof Error ? err.message : err, err instanceof z.ZodError ? err.issues : "");
  }
  return tables;
}

const reliefTables = loadReliefTables();

export function getReliefTable(ya: number): ReliefTable | null {
  return reliefTables.get(ya) ?? null;
}

export function getReliefTables(): ReliefTable[] {
  return [...reliefTables.values()];
}

/** Marginal rate percent for a chargeable income, from the relief table's tax bands. */
export function marginalTaxRatePercent(reliefTable: ReliefTable, chargeableIncomeSen: number): number {
  for (const band of reliefTable.taxBands.bands) {
    if (
      chargeableIncomeSen >= band.fromSen &&
      (band.toSen === null || chargeableIncomeSen <= band.toSen)
    ) {
      return band.ratePercent;
    }
  }
  return 0;
}

/** A date used only to validate config; keeps isRealDate imported for schema reuse clarity. */
export const isValidConfigDate = isRealDate;
