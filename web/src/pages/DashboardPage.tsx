import { useState } from "react";
import { api, type Claim, type Balances, type Receipt, type Reminder, type ClaimStatus } from "../api/client";
import { BalanceSection } from "../components/BalanceBar";
import ResultCard from "../components/ResultCard";

interface Props {
  balances: Balances;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  onChanged: () => void;
}

export default function DashboardPage({ balances, reminders, receipts, claims, onChanged }: Props) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [openReceipt, setOpenReceipt] = useState<Receipt | null>(null);

  const markClaim = async (claim: Claim, status: ClaimStatus) => {
    setBusy(claim.id);
    setError("");
    try {
      await api.patchClaim(claim.id, status);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const removeReceipt = async (receipt: Receipt) => {
    setBusy(receipt.id);
    setError("");
    try {
      await api.deleteReceipt(receipt.id);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const showReceipt = async (receipt: Receipt) => {
    if (receipt.check) {
      setOpenReceipt(receipt);
      return;
    }
    try {
      const detail = await api.receipt(receipt.id);
      setOpenReceipt(detail);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const claimActions = (c: Claim) => {
    switch (c.status) {
      case "pending":
        return (
          <>
            <button
              disabled={busy === c.id}
              onClick={() => markClaim(c, "submitted")}
              className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Mark submitted
            </button>
            <button
              disabled={busy === c.id}
              onClick={() => markClaim(c, "rejected")}
              className="text-xs text-slate-400 hover:underline disabled:opacity-50"
            >
              reject
            </button>
          </>
        );
      case "submitted":
        return (
          <>
            <button
              disabled={busy === c.id}
              onClick={() => markClaim(c, "paid")}
              className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
            >
              Mark paid
            </button>
            <button
              disabled={busy === c.id}
              onClick={() => markClaim(c, "rejected")}
              className="text-xs text-slate-400 hover:underline disabled:opacity-50"
            >
              reject
            </button>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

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
            Claims ({claims.some((c) => c.status !== "pending") ? "all statuses" : "to submit"})
          </h3>
          <ul className="mt-3 divide-y divide-slate-100">
            {claims.map((c) => (
              <li
                key={c.id}
                className={`flex items-center gap-3 py-2 text-sm ${
                  c.is_active === false ? "opacity-50" : ""
                }`}
              >
                <span className="w-24 text-slate-500 capitalize">{c.channel}</span>
                <span className="font-medium text-slate-900">
                  RM{c.amount} · {c.merchant}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-xs capitalize ${
                    c.status === "paid"
                      ? "bg-emerald-100 text-emerald-700"
                      : c.status === "submitted"
                        ? "bg-sky-100 text-sky-700"
                        : c.status === "rejected"
                          ? "bg-slate-100 text-slate-400"
                          : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {c.status}
                  {c.is_active === false && " (superseded)"}
                </span>
                {c.is_active !== false && (
                  <span className="ml-auto flex gap-2">{claimActions(c)}</span>
                )}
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
                <button
                  onClick={() => showReceipt(r)}
                  className="font-medium text-slate-900 hover:text-emerald-700 hover:underline text-left"
                >
                  {r.merchant}
                </button>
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

      {openReceipt && openReceipt.check && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
              Saved result — {openReceipt.merchant} (RM{openReceipt.amount})
            </h3>
            <button
              onClick={() => setOpenReceipt(null)}
              className="text-xs text-slate-400 hover:text-slate-600"
            >
              close
            </button>
          </div>
          <div className="mt-3">
            <ResultCard check={openReceipt.check} />
          </div>
        </section>
      )}
    </div>
  );
}
