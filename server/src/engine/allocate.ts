import type { EngineLineItem } from "./types.js";

/**
 * Split `total` sen across `weights` in proportion, with the largest-remainder method.
 * The parts are integers, never exceed their weight, and always sum to exactly `total`
 * (total must not exceed the sum of weights).
 */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  if (total >= sum) return [...weights];
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, rem: (total * w) % sum }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    if (parts[i] < weights[i]) {
      parts[i] += 1;
      left -= 1;
    }
  }
  return parts;
}

/**
 * Per line item: what is still unpaid, and what each payer took.
 *
 * The ledger also enforces the receipt-level financial invariant: insurance + company can
 * never pay more than the receipt's printed total. The allocatable budget is the smaller of
 * the line-item sum and the total, so an accepted items/total mismatch (discount, tax or
 * extraction gap) can only move money between the payers and the user, never create it.
 * Money committed to submitted/paid claims is reserved before any mutable allocation.
 */
export class Ledger {
  readonly remaining = new Map<number, number>();
  readonly insurance = new Map<number, number>();
  readonly insuranceBenefitIds = new Map<number, string>();
  readonly company = new Map<number, number>();
  readonly companyBenefitIds = new Map<number, string>();
  readonly relief = new Map<number, number>();
  readonly notes = new Map<number, string[]>();
  private budgetSen: number;
  private budgetUsedSen = 0;
  private reliefCeilingSen = Number.MAX_SAFE_INTEGER;
  private reliefTakenSen = 0;

  constructor(readonly items: EngineLineItem[], receiptTotalSen?: number) {
    for (const it of items) {
      this.remaining.set(it.id, it.amountSen);
      this.insurance.set(it.id, 0);
      this.company.set(it.id, 0);
      this.relief.set(it.id, 0);
      this.notes.set(it.id, []);
    }
    const sum = items.reduce((s, it) => s + it.amountSen, 0);
    this.budgetSen = receiptTotalSen == null ? sum : Math.min(sum, Math.max(0, receiptTotalSen));
  }

  left(itemId: number): number {
    return this.remaining.get(itemId) ?? 0;
  }

  note(itemId: number, text: string): void {
    const list = this.notes.get(itemId);
    if (list && !list.includes(text)) list.push(text);
  }

  /** What payers may still assign across the whole receipt. */
  payerRoom(): number {
    return Math.max(0, this.budgetSen - this.budgetUsedSen);
  }

  /** Commit money to a submitted/paid claim so no mutable channel can spend it first. */
  reserve(amountSen: number, allocations: { lineItemId: number; amountSen: number }[] = []): void {
    this.budgetUsedSen += Math.max(0, amountSen);
    for (const a of allocations) this.remaining.set(a.lineItemId, this.left(a.lineItemId) - a.amountSen);
  }

  /** Give reserved money back when the locked claim's own channel turn books it. */
  release(amountSen: number, allocations: { lineItemId: number; amountSen: number }[] = []): void {
    this.budgetUsedSen = Math.max(0, this.budgetUsedSen - Math.max(0, amountSen));
    for (const a of allocations) this.remaining.set(a.lineItemId, this.left(a.lineItemId) + a.amountSen);
  }

  /** Cap for new tax relief, set once the payers are done: what the user actually bore. */
  setReliefCeiling(amountSen: number): void {
    this.reliefCeilingSen = Math.max(0, amountSen);
  }

  takeRelief(amountSen: number): number {
    const take = Math.min(Math.max(0, amountSen), Math.max(0, this.reliefCeilingSen - this.reliefTakenSen));
    this.reliefTakenSen += take;
    return take;
  }

  /** Spread a payer's `total` over items in proportion to what each still owes; returns the parts. */
  pay(payer: "insurance" | "company", itemIds: number[], total: number, weights?: number[]): number[] {
    const w = weights ?? itemIds.map((id) => this.left(id));
    const capped = Math.min(total, this.payerRoom(), w.reduce((a, b) => a + b, 0));
    this.budgetUsedSen += capped;
    const parts = allocate(capped, w);
    itemIds.forEach((id, i) => {
      const part = Math.min(parts[i], this.left(id));
      parts[i] = part;
      this.remaining.set(id, this.left(id) - part);
      const book = payer === "insurance" ? this.insurance : this.company;
      book.set(id, (book.get(id) ?? 0) + part);
    });
    return parts;
  }
}
