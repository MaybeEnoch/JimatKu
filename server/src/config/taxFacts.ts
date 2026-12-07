/**
 * Loader for repo-root config/tax_facts.json — every number that can change or that
 * is unverified (proposal v3, section 11). Parsed to an all-sen internal shape so the
 * engine never mixes RM and sen. Unverified facts surface "Check with LHDN" notes in the UI.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { REPO_ROOT } from "./env.js";

const rmAmount = z.number().min(0);
const senAmount = z.number().int().min(0);

const bandSchema = z.object({
  fromSen: senAmount,
  toSen: senAmount.nullable(),
  ratePercent: z.number().min(0).max(100),
});

const factMetaSchema = z.object({
  label: z.string().min(1),
  value: z.unknown(),
  source_url: z.string().min(1),
  last_checked: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  verified: z.boolean(),
  note: z.string().optional(),
});

const taxFactsFileSchema = z.object({
  schemaVersion: z.number().int(),
  taxYear: z.number().int(),
  note: z.string().optional(),
  facts: z.object({
    filing_threshold: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    tax_bands: factMetaSchema.extend({ value: z.array(bandSchema).min(1) }),
    relief_self: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_life_cap: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_epf_cap: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_life_epf_combined_cap: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_socso_eis_cap: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_dental_sublimit: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    relief_medical_pool: factMetaSchema.extend({ value: rmAmount, unit: z.string().optional() }),
    rebate_individual: factMetaSchema.extend({
      value: rmAmount,
      unit: z.string().optional(),
      maxChargeableSen: senAmount,
    }),
    deadline_be_form: factMetaSchema,
    form_name_employee: factMetaSchema,
    login_method: factMetaSchema,
    reimbursed_excluded_from_relief: factMetaSchema,
    records_keep_years: factMetaSchema,
  }),
});

export type TaxFactsFile = z.infer<typeof taxFactsFileSchema>;
export type FactMeta = z.infer<typeof factMetaSchema>;
export type TaxBand = z.infer<typeof bandSchema>;

/** All-sen view of the facts the tax engine needs. */
export interface TaxFacts {
  taxYear: number;
  bands: TaxBand[];
  filingThresholdSen: number;
  reliefSelfSen: number;
  reliefLifeCapSen: number;
  reliefEpfCapSen: number;
  reliefLifeEpfCombinedCapSen: number;
  reliefSocsoEisCapSen: number;
  rebateSen: number;
  rebateMaxChargeableSen: number;
}

const rmToSen = (rm: number): number => Math.round(rm * 100);

function loadTaxFacts(): { facts: TaxFacts; file: TaxFactsFile } | null {
  try {
    const raw = JSON.parse(readFileSync(`${REPO_ROOT}/config/tax_facts.json`, "utf8"));
    const file = taxFactsFileSchema.parse(raw);
    const f = file.facts;
    return {
      file,
      facts: {
        taxYear: file.taxYear,
        bands: f.tax_bands.value,
        filingThresholdSen: rmToSen(f.filing_threshold.value),
        reliefSelfSen: rmToSen(f.relief_self.value),
        reliefLifeCapSen: rmToSen(f.relief_life_cap.value),
        reliefEpfCapSen: rmToSen(f.relief_epf_cap.value),
        reliefLifeEpfCombinedCapSen: rmToSen(f.relief_life_epf_combined_cap.value),
        reliefSocsoEisCapSen: rmToSen(f.relief_socso_eis_cap.value),
        rebateSen: rmToSen(f.rebate_individual.value),
        rebateMaxChargeableSen: f.rebate_individual.maxChargeableSen,
      },
    };
  } catch (err) {
    console.error("failed to load config/tax_facts.json:", err instanceof Error ? err.message : err);
    return null;
  }
}

const loaded = loadTaxFacts();

export function getTaxFacts(): TaxFacts | null {
  return loaded?.facts ?? null;
}

/** Raw file (labels, sources, verified flags) for the UI's "Last checked · Source" notes. */
export function getTaxFactsFile(): TaxFactsFile | null {
  return loaded?.file ?? null;
}

/** Every fact entry keyed by its id, for lookups when a lesson references a fact. */
export function factById(id: string): FactMeta | null {
  const f = loaded?.file.facts as Record<string, FactMeta> | undefined;
  return f?.[id] ?? null;
}
