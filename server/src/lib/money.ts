export type Sen = number;

export function assertSen(n: number): asserts n is Sen {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`invalid sen amount: ${n}`);
  }
}

/** Parse "1,234.50" | "RM 12.3" | 12.3 into integer sen with string maths (no float error). */
export function rmToSen(input: string | number): Sen {
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) throw new Error(`invalid RM amount: ${input}`);
    s = String(input);
  } else {
    s = input.trim().replace(/^RM\s*/i, "").replace(/,/g, "");
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`invalid RM amount: ${input}`);
  const whole = m[1];
  const frac = (m[2] ?? "").padEnd(2, "0");
  return Number(whole) * 100 + Number(frac || "0");
}

/** percent of an amount, round half up to the nearest sen, integer maths. */
export function percentOf(amountSen: Sen, percent: number): Sen {
  assertSen(amountSen);
  // amount * percent / 100, rounding half up
  const x = amountSen * percent;
  const q = Math.floor(x / 100);
  const r = x - q * 100;
  return r >= 50 ? q + 1 : q;
}

export function minSen(...values: Sen[]): Sen {
  for (const v of values) assertSen(v);
  return Math.min(...values);
}

export function sumSen(...values: Sen[]): Sen {
  let total = 0;
  for (const v of values) {
    assertSen(v);
    total += v;
  }
  return total;
}

/** "RM1,234.50" — for display in reasons/messages only; never used in maths. */
export function formatRM(sen: Sen): string {
  assertSen(sen);
  const whole = Math.floor(sen / 100);
  const cents = String(sen % 100).padStart(2, "0");
  const grouped = whole.toLocaleString("en-MY");
  return `RM${grouped}.${cents}`;
}
