import type { ChannelResult, ReceiptRow } from "../types.js";

export interface CompanyBenefitRule {
  category: string;
  annual_limit: number;
  reset_month: number;
  deadline: string;
}

export interface InsurancePlanRule {
  category: string;
  covered: number;
  annual_limit: number;
  exclusion_notes: string;
}

export interface ReliefRuleData {
  category: string;
  lhdn_section: string;
  relief_limit: number;
  eligibility_notes: string;
}

export interface PriorUsage {
  company: Record<string, number>;
  insurance: Record<string, number>;
  tax: Record<string, number>;
}

export const emptyUsage = (): PriorUsage => ({
  company: {},
  insurance: {},
  tax: {},
});

export function checkCompany(
  receipt: Pick<ReceiptRow, "category" | "amount">,
  benefits: CompanyBenefitRule[],
  usage: Record<string, number>
): ChannelResult {
  const benefit = benefits.find((b) => b.category === receipt.category);
  if (!benefit) {
    return {
      channel: "company",
      status: "not_covered",
      amount: 0,
      remaining: null,
      reason: `No company benefit for "${receipt.category}"`,
    };
  }

  const used = usage[receipt.category] ?? 0;
  const remaining = Math.max(0, benefit.annual_limit - used);
  const reason = `${receipt.category} RM${benefit.annual_limit}/yr`;

  if (remaining <= 0) {
    return {
      channel: "company",
      status: "limit_reached",
      amount: 0,
      remaining: 0,
      reason: `${reason} already fully used`,
      deadline: benefit.deadline,
    };
  }

  const amount = Math.min(receipt.amount, remaining);
  return {
    channel: "company",
    status: "claimable",
    amount,
    remaining: remaining - amount,
    reason,
    deadline: benefit.deadline,
  };
}

export function checkInsurance(
  receipt: Pick<ReceiptRow, "category" | "amount">,
  insuranceRules: InsurancePlanRule[],
  usage: Record<string, number>
): ChannelResult {
  const rule = insuranceRules.find((r) => r.category === receipt.category);
  if (!rule || !rule.covered) {
    return {
      channel: "insurance",
      status: "not_covered",
      amount: 0,
      remaining: rule ? rule.annual_limit : null,
      reason: rule ? rule.exclusion_notes : `No insurance coverage for "${receipt.category}"`,
    };
  }

  const used = usage[receipt.category] ?? 0;
  const remaining = Math.max(0, rule.annual_limit - used);
  const reason = `${receipt.category} covered up to RM${rule.annual_limit}/yr`;

  if (remaining <= 0) {
    return {
      channel: "insurance",
      status: "limit_reached",
      amount: 0,
      remaining: 0,
      reason: `${reason} already fully used`,
    };
  }

  return {
    channel: "insurance",
    status: "claimable",
    amount: Math.min(receipt.amount, remaining),
    remaining: remaining - Math.min(receipt.amount, remaining),
    reason,
  };
}

export function checkTax(
  receipt: Pick<ReceiptRow, "category" | "amount">,
  reliefRules: ReliefRuleData[],
  usage: Record<string, number>
): ChannelResult {
  const rule = reliefRules.find((r) => r.category === receipt.category);
  if (!rule) {
    return {
      channel: "tax",
      status: "not_eligible",
      amount: 0,
      remaining: null,
      reason: `No tax relief for "${receipt.category}"`,
    };
  }

  const used = usage[receipt.category] ?? 0;
  const remaining = Math.max(0, rule.relief_limit - used);
  const reason = `${rule.lhdn_section}: ${rule.eligibility_notes} (limit RM${rule.relief_limit})`;

  if (remaining <= 0) {
    return {
      channel: "tax",
      status: "limit_reached",
      amount: 0,
      remaining: 0,
      reason: `${rule.lhdn_section} limit fully used`,
    };
  }

  const amount = Math.min(receipt.amount, remaining);
  return {
    channel: "tax",
    status: "eligible",
    amount,
    remaining: remaining - amount,
    reason,
    deadline: "2026-12-31",
  };
}
