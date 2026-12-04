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

/** Per line item: what is still unpaid, and what each payer took. */
export class Ledger {
  readonly remaining = new Map<number, number>();
  readonly insurance = new Map<number, number>();
  readonly company = new Map<number, number>();
  readonly relief = new Map<number, number>();
  readonly notes = new Map<number, string[]>();

  constructor(readonly items: EngineLineItem[]) {
    for (const it of items) {
      this.remaining.set(it.id, it.amountSen);
      this.insurance.set(it.id, 0);
      this.company.set(it.id, 0);
      this.relief.set(it.id, 0);
      this.notes.set(it.id, []);
    }
  }

  left(itemId: number): number {
    return this.remaining.get(itemId) ?? 0;
  }

  note(itemId: number, text: string): void {
    const list = this.notes.get(itemId);
    if (list && !list.includes(text)) list.push(text);
  }

  /** Spread a payer's `total` over items in proportion to what each still owes; returns the parts. */
  pay(payer: "insurance" | "company", itemIds: number[], total: number, weights?: number[]): number[] {
    const w = weights ?? itemIds.map((id) => this.left(id));
    const capped = Math.min(total, w.reduce((a, b) => a + b, 0));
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
