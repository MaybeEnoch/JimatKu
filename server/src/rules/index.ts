import type {
  ChannelResult,
  CompanyBenefitRule,
  InsurancePlanRule,
  ReceiptLike,
  ReliefRuleData,
} from "../types.js";

/**
 * Period helpers: the benefit/tax year for a receipt. Seeded rules reset in
 * January, so the period is simply the receipt's calendar year.
 */
export function periodForDate(date: string, resetMonth = 1): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  // resetMonth 1 = calendar year. A mid-year reset (e.g. 7) rolls over in July.
  return month >= resetMonth ? year : year - 1;
}

/**
 * Company-first allocation policy (documented demo default, not policy fact):
 * reimbursement channels (company, insurance) are filled in that order and the
 * sum never exceeds the receipt amount. Tax relief estimates apply to the
 * out-of-pocket (unreimbursed) portion of the expense.
 */
export function allocateReimbursement(
  companyAmount: number,
  insuranceAmount: number,
  receiptAmount: number
): { company: number; insurance: number } {
  const company = Math.max(0, Math.min(companyAmount, receiptAmount));
  const insurance = Math.max(0, Math.min(insuranceAmount, receiptAmount - company));
  return { company, insurance };
}

export function checkCompany(
  receipt: ReceiptLike,
  benefits: CompanyBenefitRule[],
  groupUsageSen: number
): ChannelResult {
  const benefit = benefits.find((b) => b.category === receipt.category);
  if (!benefit) {
    return {
      channel: "company",
      status: "not_covered",
      amount_sen: 0,
      remaining_sen: null,
      reason: `No company benefit for "${receipt.category}"`,
    };
  }

  const remaining = Math.max(0, benefit.annual_limit_sen - groupUsageSen);
  const reason = `${receipt.category} RM${(benefit.annual_limit_sen / 100).toFixed(0)}/yr`;

  if (remaining <= 0) {
    return {
      channel: "company",
      status: "limit_reached",
      amount_sen: 0,
      remaining_sen: 0,
      reason: `${reason} already fully used`,
      deadline: benefit.deadline,
    };
  }

  const amount = Math.min(receipt.amount_sen, remaining);
  return {
    channel: "company",
    status: "claimable",
    amount_sen: amount,
    remaining_sen: remaining - amount,
    reason,
    deadline: benefit.deadline,
  };
}

export function checkInsurance(
  receipt: ReceiptLike,
  insuranceRules: InsurancePlanRule[],
  groupUsageSen: number
): ChannelResult {
  const rule = insuranceRules.find((r) => r.category === receipt.category);
  if (!rule || !rule.covered) {
    return {
      channel: "insurance",
      status: "not_covered",
      amount_sen: 0,
      remaining_sen: rule ? rule.annual_limit_sen : null,
      reason: rule ? rule.exclusion_notes : `No insurance coverage for "${receipt.category}"`,
    };
  }

  const remaining = Math.max(0, rule.annual_limit_sen - groupUsageSen);
  const reason = `${receipt.category} covered up to RM${(rule.annual_limit_sen / 100).toFixed(0)}/yr`;

  if (remaining <= 0) {
    return {
      channel: "insurance",
      status: "limit_reached",
      amount_sen: 0,
      remaining_sen: 0,
      reason: `${reason} already fully used`,
    };
  }

  return {
    channel: "insurance",
    status: "claimable",
    amount_sen: Math.min(receipt.amount_sen, remaining),
    remaining_sen: remaining - Math.min(receipt.amount_sen, remaining),
    reason,
  };
}

/**
 * Tax relief on what the user paid themselves (v2 claim waterfall): pass the
 * amount left after company and insurance as eligibleAmountSen. The cap is the
 * group's shared limit, further capped by the category's sub-limit if it has one.
 */
export function checkTax(
  receipt: ReceiptLike,
  reliefRules: ReliefRuleData[],
  groupUsageSen: number,
  categoryUsageSen: number,
  eligibleAmountSen: number
): ChannelResult {
  const rule = reliefRules.find((r) => r.category === receipt.category);
  if (!rule) {
    return {
      channel: "tax",
      status: "not_eligible",
      amount_sen: 0,
      remaining_sen: null,
      reason: `No tax relief for "${receipt.category}"`,
    };
  }

  const groupRemaining = Math.max(0, rule.relief_limit_sen - groupUsageSen);
  const remaining =
    rule.sublimit_sen === null
      ? groupRemaining
      : Math.min(groupRemaining, Math.max(0, rule.sublimit_sen - categoryUsageSen));
  const rm = (sen: number) => `RM${(sen / 100).toFixed(0)}`;
  const limitLabel =
    rule.sublimit_sen === null
      ? `shared ${rule.limit_group} limit ${rm(rule.relief_limit_sen)}`
      : `${receipt.category} sub-limit ${rm(rule.sublimit_sen)} within shared ${rule.limit_group} limit ${rm(rule.relief_limit_sen)}`;
  const reason = `${rule.lhdn_section}: ${rule.eligibility_notes} (${limitLabel})`;

  if (eligibleAmountSen <= 0) {
    return {
      channel: "tax",
      status: "not_eligible",
      amount_sen: 0,
      remaining_sen: remaining,
      reason: `${rule.lhdn_section}: nothing left to claim, fully reimbursed by company/insurance`,
    };
  }

  if (remaining <= 0) {
    return {
      channel: "tax",
      status: "limit_reached",
      amount_sen: 0,
      remaining_sen: 0,
      reason: `${rule.lhdn_section}: ${limitLabel} fully used`,
    };
  }

  const amount = Math.min(eligibleAmountSen, remaining);
  return {
    channel: "tax",
    status: "eligible",
    amount_sen: amount,
    remaining_sen: remaining - amount,
    reason,
  };
}
