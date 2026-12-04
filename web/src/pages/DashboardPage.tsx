import { useState } from "react";
import { api, type Claim, type Balances, type Receipt, type Reminder } from "../api/client";
import { BalanceSection } from "../components/BalanceBar";
import { Button, statusPill, categoryChipClass } from "../components/ui";
import {
  CameraIcon,
  ChannelIcon,
  CheckIcon,
  ClockIcon,
  TrashIcon,
  UploadIcon,
  WalletIcon,
} from "../components/Icons";
import { capitalize, channelMeta, prettyDate, rm } from "../lib/format";

interface Props {
  balances: Balances;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  onChanged: () => void;
}

export default function DashboardPage({ balances, reminders, receipts, claims, onChanged }: Props) {
  const [busy, setBusy] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  const markClaim = async (claim: Claim, status: Claim["status"]) => {
    setBusy(claim.id);
    try {
      await api.patchClaim(claim.id, status);
      onChanged();
    } finally {
      setBusy("");
    }
  };

  const removeReceipt = async (receipt: Receipt) => {
    setBusy(receipt.id);
    try {
      await api.deleteReceipt(receipt.id);
      setConfirmDelete("");
      onChanged();
    } finally {
      setBusy("");
    }
  };

  const totalRemaining = (["company", "insurance", "tax"] as const).reduce(
    (sum, ch) => sum + balances[ch].reduce((s, row) => s + row.remaining, 0),
    0,
  );

  const pendingCount = claims.filter((c) => c.status === "pending").length;
  const paidTotal = claims
    .filter((c) => c.status === "paid")
    .reduce((sum, c) => sum + c.amount, 0);

  return (
    <div className="space-y-5">
      {/* Hero stats */}
      <section className="grid grid-cols-3 gap-3">
        <StatTile
          label="Left to claim"
          value={rm(totalRemaining)}
          tone="brand"
          icon={<WalletIcon className="h-5 w-5" />}
        />
        <StatTile
          label="To submit"
          value={String(pendingCount)}
          tone={pendingCount > 0 ? "amber" : "neutral"}
          icon={<UploadIcon className="h-5 w-5" />}
        />
        <StatTile
          label="Paid this year"
          value={rm(paidTotal)}
          tone="emerald"
          icon={<CheckIcon className="h-5 w-5" />}
        />
      </section>

      {/* Reminders */}
      {reminders.length > 0 && (
        <section className="space-y-2">
          {reminders.map((r) => (
            <div
              key={r.title}
              className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                <ClockIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-amber-900">{r.title}</p>
                <p className="mt-0.5 text-sm leading-snug text-amber-800">{r.detail}</p>
              </div>
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold font-mono text-amber-700">
                {r.date}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Balances */}
      <div className="grid gap-4 lg:grid-cols-3">
        <BalanceSection channel="company" rows={balances.company} />
        <BalanceSection channel="insurance" rows={balances.insurance} />
        <BalanceSection channel="tax" rows={balances.tax} />
      </div>

      {/* Claims */}
      <section className="card p-5">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">
            Claims pipeline
          </h3>
          <span className="text-xs font-semibold text-ink-faint">
            {pendingCount} to submit · {claims.length} total
          </span>
        </div>

        {claims.length === 0 ? (
          <EmptyState
            icon={<UploadIcon className="h-6 w-6" />}
            title="No claims yet"
            body="Snap a receipt and we'll create claims for every channel that covers it."
          />
        ) : (
          <ul className="mt-3 divide-y divide-stone-100">
            {claims.map((c) => {
              const pill = statusPill[c.status] ?? statusPill.pending;
              const meta = channelMeta[c.channel];
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-ink-soft">
                    <ChannelIcon channel={meta.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {rm(c.amount)} · {c.merchant ?? "Receipt"}
                    </p>
                    <p className="text-xs text-ink-faint">
                      {meta.short} · {c.receipt_date ? prettyDate(c.receipt_date) : ""}
                    </p>
                  </div>
                  <span className={`chip ${pill.tone === "neutral" ? "bg-stone-100 text-stone-600" : ""} ${
                    pill.tone === "success" ? "bg-emerald-100 text-emerald-800" :
                    pill.tone === "info" ? "bg-sky-100 text-sky-800" :
                    pill.tone === "warn" ? "bg-amber-100 text-amber-800" :
                    pill.tone === "danger" ? "bg-rose-100 text-rose-700" : ""
                  }`}>
                    {pill.label}
                  </span>
                  <span className="flex gap-2">
                    {c.status === "pending" && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy === c.id}
                        onClick={() => markClaim(c, "submitted")}
                      >
                        Mark submitted
                      </Button>
                    )}
                    {c.status === "submitted" && (
                      <Button
                        size="sm"
                        disabled={busy === c.id}
                        onClick={() => markClaim(c, "paid")}
                      >
                        Mark paid
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Receipt history */}
      <section className="card p-5">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">
          Receipt history
        </h3>

        {receipts.length === 0 ? (
          <EmptyState
            icon={<CameraIcon className="h-6 w-6" />}
            title="No receipts yet"
            body="Snap your first medical, dental, or optical receipt on the Snap tab."
          />
        ) : (
          <ul className="mt-3 divide-y divide-stone-100">
            {receipts.map((r) => {
              const deleting = confirmDelete === r.id;
              return (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${categoryChipClass(
                      r.category,
                    )}`}
                  >
                    {capitalize(r.category).slice(0, 2)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{r.merchant}</p>
                    <p className="text-xs text-ink-faint">
                      {rm(r.amount)} · {prettyDate(r.date)} · for {r.patient}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.claims && r.claims.length > 0 && (
                      <span className="hidden text-xs font-medium text-ink-faint sm:inline">
                        {r.claims.length} claim{r.claims.length > 1 ? "s" : ""}
                      </span>
                    )}
                    {deleting ? (
                      <span className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy === r.id}
                          onClick={() => removeReceipt(r)}
                        >
                          {busy === r.id ? "Deleting…" : "Confirm"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDelete("")}
                        >
                          Cancel
                        </Button>
                      </span>
                    ) : (
                      <button
                        title="Delete receipt"
                        disabled={busy === r.id}
                        onClick={() => setConfirmDelete(r.id)}
                        className="rounded-lg p-2 text-ink-faint transition-colors hover:bg-rose-50 hover:text-rose-500"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: string;
  tone: "brand" | "amber" | "emerald" | "neutral";
  icon: React.ReactNode;
}) {
  const tones = {
    brand: "bg-brand-600 text-white",
    amber: "bg-amber-100 text-amber-700",
    emerald: "bg-emerald-100 text-emerald-700",
    neutral: "bg-stone-100 text-stone-500",
  } as const;
  return (
    <div className="card flex flex-col gap-1.5 p-3.5">
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tones[tone]}`}>
        {icon}
      </span>
      <p className="text-lg font-extrabold leading-tight tracking-tight text-ink">{value}</p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{label}</p>
    </div>
  );
}

function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 px-6 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
        {icon}
      </span>
      <p className="text-sm font-bold text-ink">{title}</p>
      <p className="max-w-xs text-xs leading-relaxed text-ink-faint">{body}</p>
    </div>
  );
}
