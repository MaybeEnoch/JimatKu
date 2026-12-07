/**
 * Shared UI kit. Buttons, pills, skeletons and the channel colour identity come from the
 * team's web redesign; the rest (toasts, modal, count-up, status chips, money input,
 * confidence badge) was added for the Part 4 pages.
 */
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { formatRM, parseRMInput, senToInput } from "../lib/format";
import { AlertIcon, CheckIcon, ChevronLeftIcon, InfoIcon, RefreshIcon, XIcon } from "./Icons";
import { useTranslation } from "react-i18next";

export type Channel = "company" | "insurance" | "tax";

/* ---------- Buttons ---------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all " +
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 " +
  "disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white shadow-pop hover:bg-brand-700",
  secondary: "border border-stone-300 bg-white text-ink-soft hover:border-brand-400 hover:text-brand-700",
  ghost: "text-ink-soft hover:bg-brand-50 hover:text-brand-700",
  danger: "border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  busy?: boolean;
};

export function Button({ variant = "primary", size = "md", className = "", busy, children, disabled, ...rest }: ButtonProps) {
  const sizes = { sm: "px-3 py-1.5 text-xs", md: "px-4 py-2.5 text-sm", lg: "w-full px-6 py-3.5 text-base" } as const;
  return (
    <button
      type="button"
      className={`${buttonBase} ${buttonVariants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled || busy}
      {...rest}
    >
      {busy && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- Status pills ---------- */

export type PillTone = "success" | "info" | "warn" | "danger" | "neutral" | "violet";

const pillTones: Record<PillTone, string> = {
  success: "bg-emerald-100 text-emerald-800",
  info: "bg-sky-100 text-sky-800",
  warn: "bg-amber-100 text-amber-800",
  danger: "bg-rose-100 text-rose-700",
  neutral: "bg-stone-100 text-stone-600",
  violet: "bg-violet-100 text-violet-800",
};

export function Pill({ tone, children, title }: { tone: PillTone; children: ReactNode; title?: string }) {
  return (
    <span className={`chip ${pillTones[tone]}`} title={title}>
      {children}
    </span>
  );
}

/** Every engine, receipt, claim and relief status with a text label (colour is never the only signal). */
export const statusPill: Record<string, { label: string; tone: PillTone }> = {
  claimable: { label: "Claimable", tone: "success" },
  eligible: { label: "Eligible", tone: "violet" },
  limit_reached: { label: "Limit reached", tone: "warn" },
  not_covered: { label: "Not covered", tone: "danger" },
  not_eligible: { label: "Not eligible", tone: "neutral" },
  not_applicable: { label: "Not applicable", tone: "neutral" },
  needs_review: { label: "Needs review", tone: "warn" },
  deadline_passed: { label: "Deadline passed", tone: "danger" },
  out_of_period: { label: "Outside benefit year", tone: "neutral" },
  waiting_period: { label: "Waiting period", tone: "warn" },
  frequency_exceeded: { label: "Already used", tone: "warn" },
  locked: { label: "Locked", tone: "info" },
  other_year: { label: "Other tax year", tone: "neutral" },
  pending: { label: "To submit", tone: "warn" },
  submitted: { label: "Submitted", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  planned: { label: "Planned", tone: "violet" },
  kept: { label: "Kept", tone: "info" },
  filed: { label: "Filed", tone: "success" },
  uploaded: { label: "Uploading", tone: "neutral" },
  extracting: { label: "Reading", tone: "info" },
  ready: { label: "Ready", tone: "success" },
  checked: { label: "Checked", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  draft: { label: "Draft", tone: "warn" },
  active: { label: "Active", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
};

export function StatusChip({ status }: { status: string }) {
  const { t } = useTranslation();
  const s = statusPill[status] ?? { label: status.replace(/_/g, " "), tone: "neutral" as PillTone };
  // The pill map keeps English labels as fallback; the i18n file holds the translated ones.
  const translated = t(`status.${status}`);
  return <Pill tone={s.tone}>{translated === `status.${status}` ? s.label : translated}</Pill>;
}

/* ---------- Channel colour identity: insurance sky, company emerald, tax violet, you slate ---------- */

export const channelTheme: Record<Channel | "you", { text: string; bg: string; soft: string; bar: string; border: string; label: string }> = {
  company: { text: "text-emerald-700", bg: "bg-emerald-600", soft: "bg-emerald-50", bar: "bg-emerald-500", border: "border-emerald-200", label: "Company" },
  insurance: { text: "text-sky-700", bg: "bg-sky-600", soft: "bg-sky-50", bar: "bg-sky-500", border: "border-sky-200", label: "Insurance" },
  tax: { text: "text-violet-700", bg: "bg-violet-600", soft: "bg-violet-50", bar: "bg-violet-500", border: "border-violet-200", label: "Tax relief" },
  you: { text: "text-slate-700", bg: "bg-slate-600", soft: "bg-slate-50", bar: "bg-slate-400", border: "border-slate-200", label: "You pay" },
};

/* ---------- Layout bits ---------- */

export function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{children}</h3>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && (
          <a href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
            <ChevronLeftIcon className="h-4 w-4" /> {back.label}
          </a>
        )}
        <h2 className="text-2xl font-extrabold tracking-tight text-ink">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <AlertIcon className="mt-0.5 h-5 w-5 text-rose-500" />
      <p className="flex-1 text-sm text-rose-700">{message}</p>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshIcon className="h-4 w-4" /> Retry
        </Button>
      )}
    </div>
  );
}

export function Notice({ tone = "warn", children }: { tone?: "warn" | "info"; children: ReactNode }) {
  const cls = tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-200 bg-sky-50 text-sky-800";
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${cls}`}>
      <InfoIcon className="mt-0.5 h-4 w-4" />
      <div className="flex-1">{children}</div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 px-6 py-10 text-center">
      <p className="text-sm font-bold text-ink">{title}</p>
      {body && <p className="max-w-xs text-xs leading-relaxed text-ink-faint">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Disclaimer({ text }: { text?: string | null }) {
  return (
    <p className="text-[11px] leading-snug text-ink-faint">
      {text ?? "Tax figures are estimates based on the LHDN YA2026 relief table. Tax relief reduces your chargeable income; it is not cash back."}
    </p>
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

/* ---------- Count-up numbers ---------- */

export function CountUp({ value, format = (n) => String(Math.round(n)), duration = 0.9 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      return;
    }
    const controls = animate(from.current, value, {
      duration,
      ease: "easeOut",
      onUpdate: (v) => setShown(v),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, duration, reduce]);
  return <>{format(shown)}</>;
}

export const CountUpRM = ({ sen }: { sen: number }) => <CountUp value={sen} format={(n) => formatRM(Math.round(n))} />;

/* ---------- Progress bar ---------- */

export function ProgressBar({ value, max = 100, className = "bg-brand-500", height = "h-1.5" }: { value: number; max?: number; className?: string; height?: string }) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className={`w-full overflow-hidden rounded-full bg-stone-100 ${height}`}>
      <motion.div className={`${height} rounded-full ${className}`} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
    </div>
  );
}

/* ---------- Confidence badge ---------- */

export function ConfidenceBadge({ value }: { value: number | undefined | null }) {
  if (value == null) return null;
  const pct = Math.round(value * 100);
  const tone: PillTone = value >= 0.9 ? "success" : value >= 0.7 ? "warn" : "danger";
  return (
    <Pill tone={tone} title="How sure ILMU AI was about this">
      {pct}% sure
    </Pill>
  );
}

/* ---------- Money input ---------- */

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  valueSen: number | null | undefined;
  onChangeSen: (sen: number | null) => void;
  invalid?: boolean;
  /** Allow a negative amount, such as a rounding adjustment. */
  signed?: boolean;
  /** Shown inside the field; "RM" unless the amount is in another currency. */
  prefix?: string;
};

/** Accepts "1,234.50"; reports sen on blur (and on every valid keystroke). */
export function MoneyInput({ valueSen, onChangeSen, invalid, signed = false, prefix = "RM", className = "", ...rest }: MoneyInputProps) {
  const [text, setText] = useState(senToInput(valueSen));
  const [bad, setBad] = useState(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(senToInput(valueSen));
  }, [valueSen]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-ink-faint">{prefix}</span>
      <input
        inputMode="decimal"
        style={{ paddingLeft: `${Math.max(2.5, 1 + prefix.length * 0.65)}rem` }}
        className={`input-base tabular-nums ${bad || invalid ? "border-rose-400 ring-2 ring-rose-100" : ""} ${className}`}
        value={text}
        onFocus={() => (focused.current = true)}
        onChange={(e) => {
          setText(e.target.value);
          try {
            onChangeSen(parseRMInput(e.target.value, signed));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
        onBlur={() => {
          focused.current = false;
          if (!bad) setText(senToInput(valueSen));
        }}
        aria-invalid={bad || invalid}
        {...rest}
      />
    </div>
  );
}

/* ---------- Modal ---------- */

/** Open dialogs, oldest first: Esc closes only the one on top. */
const openModals: symbol[] = [];

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean | "xl"; footer?: ReactNode }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = Symbol();
    openModals.push(me);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openModals[openModals.length - 1] === me && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      openModals.splice(openModals.indexOf(me), 1);
    };
  }, [open]);
  // Rendered into <body>: a parent with a backdrop blur or transform (the sticky header, the
  // animated page wrapper) would otherwise trap the fixed overlay inside itself.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 p-4 sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ${wide === "xl" ? "max-w-6xl" : wide ? "max-w-4xl" : "max-w-lg"}`}
            initial={{ y: 12, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 12, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
              <h3 className="text-lg font-extrabold text-ink">{title}</h3>
              <button className="rounded-lg p-1.5 text-ink-faint hover:bg-stone-100" onClick={onClose} aria-label="Close">
                <XIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-stone-100 px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/** A panel that slides in from the right edge for longer forms; full width on a phone. */
export function SidePanel({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A dialog opened from inside the panel sits above it and takes Esc first.
      if (e.key === "Escape" && [...document.querySelectorAll('[role="dialog"]')].pop() === panel.current) close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus();
    };
  }, [open]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex justify-end overflow-hidden bg-gray-900/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex h-full w-full max-w-2xl flex-col bg-mist shadow-2xl outline-none sm:rounded-l-3xl sm:overflow-hidden"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-4">
              <h3 id={titleId} className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-ink">
                {title}
              </h3>
              <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:bg-stone-100" onClick={onClose} aria-label="Close">
                <XIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/** Promise-based confirm dialog. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; confirmLabel: string; danger?: boolean; resolve: (ok: boolean) => void } | null>(null);
  const confirm = useCallback(
    (opts: { title: string; body: ReactNode; confirmLabel?: string; danger?: boolean }) =>
      new Promise<boolean>((resolve) => setState({ confirmLabel: "Confirm", ...opts, resolve })),
    []
  );
  const close = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
  };
  const dialog = (
    <Modal
      open={state !== null}
      onClose={() => close(false)}
      title={state?.title ?? ""}
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant={state?.danger ? "danger" : "primary"} onClick={() => close(true)}>
            {state?.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-ink-soft">{state?.body}</div>
    </Modal>
  );
  return { confirm, dialog };
}

/* ---------- Toasts ---------- */

interface Toast {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
}

const ToastContext = createContext<(tone: Toast["tone"], message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const push = useCallback((tone: Toast["tone"], message: string) => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-3), { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-28 md:bottom-6 md:left-56 lg:left-64" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40 }}
              className={`pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium shadow-card ${
                t.tone === "success" ? "bg-ink text-white" : t.tone === "error" ? "bg-rose-600 text-white" : "bg-white text-ink"
              }`}
            >
              {t.tone === "success" ? <CheckIcon className="h-5 w-5 text-brand-300" /> : t.tone === "error" ? <AlertIcon className="h-5 w-5" /> : <InfoIcon className="h-5 w-5 text-sky-500" />}
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  return {
    success: (m: string) => push("success", m),
    error: (m: string) => push("error", m),
    info: (m: string) => push("info", m),
  };
}

/* ---------- Form field ---------- */

export function Field({ label, children, hint, error, htmlFor }: { label: string; children: ReactNode; hint?: ReactNode; error?: string; htmlFor?: string }) {
  return (
    <div>
      <label className="label-base" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? <p className="mt-1 text-xs font-medium text-rose-600">{error}</p> : hint ? <p className="mt-1 text-xs text-ink-faint">{hint}</p> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-brand-600" : "bg-stone-300"}`}
    >
      <motion.span layout className="inline-block h-5 w-5 rounded-full bg-white shadow" style={{ marginLeft: checked ? 22 : 2 }} />
    </button>
  );
}
