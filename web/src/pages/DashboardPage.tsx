import { useState } from "react";
import { api, type Claim, type Balances, type Receipt, type Reminder } from "../api/client";
import { BalanceSection } from "../components/BalanceBar";

interface Props {
  balances: Balances;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  onChanged: () => void;
}

export default function DashboardPage({ balances, reminders, receipts, claims, onChanged }: Props) {
  const [busy, setBusy] = useState("");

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
      onChanged();
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      {reminders.length > 0 && (
        <section className="space-y-2">
          {reminders.map((r) => (
            <div
              key={r.title}
              className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3"
            >
              <span className="text-lg">⏰</span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-amber-900">{r.title}</p>
                <p className="text-sm text-amber-800">{r.detail}</p>
              </div>
              <span className="ml-auto shrink-0 text-xs font-mono text-amber-700">{r.date}</span>
            </div>
          ))}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <BalanceSection channel="company" rows={balances.company} />
        <BalanceSection channel="insurance" rows={balances.insurance} />
        <BalanceSection channel="tax" rows={balances.tax} />
      </div>

      {claims.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
            Claims to submit
          </h3>
          <ul className="mt-3 divide-y divide-slate-100">
            {claims.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-24 text-slate-500 capitalize">{c.channel}</span>
                <span className="font-medium text-slate-900">
                  RM{c.amount} · {c.merchant}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-600">
                  {c.status}
                </span>
                <span className="ml-auto flex gap-2">
                  {c.status === "pending" && (
                    <button
                      disabled={busy === c.id}
                      onClick={() => markClaim(c, "submitted")}
                      className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Mark submitted
                    </button>
                  )}
                  {c.status === "submitted" && (
                    <button
                      disabled={busy === c.id}
                      onClick={() => markClaim(c, "paid")}
                      className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      Mark paid
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
          Receipt history
        </h3>
        {receipts.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">No receipts yet — snap one on the Snap tab.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="font-medium text-slate-900">{r.merchant}</span>
                <span className="text-slate-600">RM{r.amount}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-600">
                  {r.category}
                </span>
                <span className="text-xs text-slate-400">
                  {r.date} · for {r.patient}
                </span>
                <button
                  disabled={busy === r.id}
                  onClick={() => removeReceipt(r)}
                  className="ml-auto text-xs text-rose-500 hover:underline disabled:opacity-50"
                >
                  delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
