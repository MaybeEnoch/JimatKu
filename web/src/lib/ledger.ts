/** Shared bits of the money screens: account types, category names, date helpers. */
import type { TFunction } from "i18next";
import type { ComponentType, SVGProps } from "react";
import type { Account, AccountType, Category } from "../api/client";
import { BankIcon, ChartIcon, CoinsIcon, TargetIcon, WalletIcon, AlertIcon, RepeatIcon } from "../components/Icons";

type IconType = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

/** Order shown on the Accounts tab, with the icon and tint of each type. */
export const ACCOUNT_TYPES: { type: AccountType; Icon: IconType; tone: string }[] = [
  { type: "cash", Icon: CoinsIcon, tone: "bg-amber-100 text-amber-700" },
  { type: "bank", Icon: BankIcon, tone: "bg-sky-100 text-sky-700" },
  { type: "card", Icon: WalletIcon, tone: "bg-violet-100 text-violet-700" },
  { type: "savings", Icon: TargetIcon, tone: "bg-emerald-100 text-emerald-700" },
  { type: "prepaid", Icon: RepeatIcon, tone: "bg-teal-100 text-teal-700" },
  { type: "investment", Icon: ChartIcon, tone: "bg-indigo-100 text-indigo-700" },
  { type: "outstanding", Icon: AlertIcon, tone: "bg-rose-100 text-rose-700" },
];

export const accountMeta = (type: AccountType) => ACCOUNT_TYPES.find((a) => a.type === type) ?? ACCOUNT_TYPES[0];

/** "Cash", "Credit card", "Debit card", … in the user's language. */
export function accountKindLabel(t: TFunction, a: Pick<Account, "type" | "cardKind">): string {
  return a.type === "card" ? t(`money.cardKind.${a.cardKind ?? "debit"}`) : t(`money.accountType.${a.type}`);
}

/** Built-in categories are translated; custom ones show the name the user typed. */
export function categoryLabel(t: TFunction, key: string, categories?: Category[]): string {
  const found = categories?.find((c) => c.key === key);
  if (found && !found.builtin) return found.name;
  return t(`categories.${key}`, { defaultValue: found?.name ?? key.replace(/^custom_/, "").replace(/_/g, " ") });
}

export const pad = (n: number) => String(n).padStart(2, "0");
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = () => isoOf(new Date());
export const monthRange = (d = new Date()) => ({ from: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, to: isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)) });

/** "Today", "Yesterday" or "Mon, 7 Dec 2026". */
export function dayLabel(t: TFunction, iso: string, lang: string): string {
  const today = todayIso();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === today) return t("home.today");
  if (iso === isoOf(y)) return t("home.yesterday");
  const [yy, mm, dd] = iso.split("-").map(Number);
  return new Date(yy, mm - 1, dd).toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
