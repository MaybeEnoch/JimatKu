import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Channel } from "../api/client";
import { AlertIcon } from "./Icons";

/* ---------- Buttons ---------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all " +
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 " +
  "disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white shadow-pop hover:bg-brand-700",
  secondary:
    "border border-stone-300 bg-white text-ink-soft hover:border-brand-400 hover:text-brand-700",
  ghost: "text-ink-soft hover:bg-brand-50 hover:text-brand-700",
  danger: "border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
};

export function Button({ variant = "primary", size = "md", className = "", ...rest }: ButtonProps) {
  const sizes = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2.5 text-sm",
    lg: "w-full px-6 py-3.5 text-base",
  } as const;
  return (
    <button
      className={`${buttonBase} ${buttonVariants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    />
  );
}

/* ---------- Status pills ---------- */

export type PillTone = "success" | "info" | "warn" | "danger" | "neutral";

const pillTones: Record<PillTone, string> = {
  success: "bg-emerald-100 text-emerald-800",
  info: "bg-sky-100 text-sky-800",
  warn: "bg-amber-100 text-amber-800",
  danger: "bg-rose-100 text-rose-700",
  neutral: "bg-stone-100 text-stone-600",
};

export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return <span className={`chip ${pillTones[tone]}`}>{children}</span>;
}

export const statusPill: Record<string, { label: string; tone: PillTone }> = {
  claimable: { label: "Claimable", tone: "success" },
  eligible: { label: "Eligible", tone: "info" },
  limit_reached: { label: "Limit reached", tone: "warn" },
  not_covered: { label: "Not covered", tone: "danger" },
  not_eligible: { label: "Not eligible", tone: "danger" },
  pending: { label: "To submit", tone: "warn" },
  submitted: { label: "Submitted", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
};

/* ---------- Channel colour identity ---------- */

export const channelTheme: Record<
  Channel,
  { text: string; bg: string; soft: string; bar: string; border: string }
> = {
  company: {
    text: "text-emerald-700",
    bg: "bg-emerald-600",
    soft: "bg-emerald-50",
    bar: "bg-emerald-500",
    border: "border-emerald-200",
  },
  insurance: {
    text: "text-sky-700",
    bg: "bg-sky-600",
    soft: "bg-sky-50",
    bar: "bg-sky-500",
    border: "border-sky-200",
  },
  tax: {
    text: "text-violet-700",
    bg: "bg-violet-600",
    soft: "bg-violet-50",
    bar: "bg-violet-500",
    border: "border-violet-200",
  },
};

export function categoryChipClass(category: string): string {
  const map: Record<string, string> = {
    dental: "bg-emerald-50 text-emerald-700",
    medical: "bg-sky-50 text-sky-700",
    optical: "bg-violet-50 text-violet-700",
    wellness: "bg-amber-50 text-amber-700",
  };
  return map[category] ?? "bg-stone-100 text-stone-600";
}

/* ---------- Section heading ---------- */

export function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{children}</h3>
  );
}

/* ---------- Error banner ---------- */

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4"
    >
      <AlertIcon className="mt-0.5 h-5 w-5 text-rose-500" />
      <p className="text-sm text-rose-700">{message}</p>
    </div>
  );
}

/* ---------- Skeletons ---------- */

export function SkeletonCard() {
  return (
    <div className="card animate-pulse p-5">
      <div className="h-4 w-1/3 rounded bg-stone-200" />
      <div className="mt-4 h-8 w-2/3 rounded bg-stone-200" />
      <div className="mt-3 h-3 w-full rounded bg-stone-100" />
    </div>
  );
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="card animate-pulse divide-y divide-stone-100 p-0">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <div className="h-10 w-10 rounded-xl bg-stone-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/3 rounded bg-stone-200" />
            <div className="h-3 w-1/3 rounded bg-stone-100" />
          </div>
          <div className="h-6 w-16 rounded-full bg-stone-100" />
        </div>
      ))}
    </div>
  );
}
