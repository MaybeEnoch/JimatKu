/** Money is always integer sen. Never use float maths for money in the UI. */

export function formatRM(sen: number | null | undefined): string {
  if (sen == null) return "—";
  const negative = sen < 0;
  const abs = Math.abs(Math.trunc(sen));
  const ringgit = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${negative ? "-" : ""}RM${ringgit.toLocaleString("en-US")}.${String(cents).padStart(2, "0")}`;
}

/** Money in any currency: RM1,234.50 for the base currency, "USD 1,234.50" for others. */
export function formatMoney(sen: number | null | undefined, currency = "MYR"): string {
  if (currency === "MYR") return formatRM(sen);
  if (sen == null) return "—";
  const abs = Math.abs(Math.trunc(sen));
  return `${sen < 0 ? "-" : ""}${currency} ${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}

/** Short form without cents when whole: RM300 / RM12.50. */
export function formatRMShort(sen: number | null | undefined): string {
  if (sen == null) return "—";
  return sen % 100 === 0 ? `RM${(sen / 100).toLocaleString("en-US")}` : formatRM(sen);
}

/** "1,234.5" -> 123450. Returns null for empty input; throws on anything that is not money. `signed` allows "-0.02". */
export function parseRMInput(input: string, signed = false): number | null {
  const s = input.trim().replace(/^RM\s*/i, "").replace(/,/g, "");
  if (s === "") return null;
  const m = /^(-)?(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (m[1] && !signed)) throw new Error(`"${input}" is not an amount`);
  const sen = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -sen : sen;
}

/** Sen to the plain input string "1234.50" (no thousands separator, for editing). */
export function senToInput(sen: number | null | undefined): string {
  if (sen == null) return "";
  const abs = Math.abs(sen);
  return `${sen < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-15" -> "15 Jan 2027". */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function daysLeftLabel(days: number | null | undefined): string {
  if (days == null) return "";
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} ago`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `${days} days`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function humanize(code: string): string {
  return capitalize(code.replace(/_/g, " "));
}
