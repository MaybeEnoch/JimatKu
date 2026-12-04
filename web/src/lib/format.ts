import type { Channel } from "../api/client";

export function rm(amount: number): string {
  return `RM${amount.toLocaleString("en-MY")}`;
}

export function prettyDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}

export const channelMeta: Record<Channel, { label: string; short: string; icon: string }> = {
  company: { label: "Company benefits", short: "Company", icon: "briefcase" },
  insurance: { label: "Insurance", short: "Insurance", icon: "shield" },
  tax: { label: "Tax relief", short: "Tax", icon: "receipt" },
};

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
