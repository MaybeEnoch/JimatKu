import { useRef, useState } from "react";
import { api } from "../api/client";
import { Button, EmptyState, ErrorBanner, PageHeader, SkeletonList, StatusChip } from "../components/ui";
import { useAppState, useLoad } from "../lib/appState";
import { formatDate, formatRM } from "../lib/format";
import { navigate } from "../lib/router";

const FILTERS = [
  { key: "", label: "All", missing: false },
  { key: "needs_review,ready", label: "Needs review", missing: false },
  { key: "checked", label: "Checked", missing: false },
  { key: "failed", label: "Failed", missing: false },
  { key: "", label: "Missing receipt", missing: true },
];

export default function ReceiptsPage() {
  const { profile } = useAppState();
  const [status, setStatus] = useState("");
  const [missing, setMissing] = useState(false);
  const [memberId, setMemberId] = useState<number | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, error, loading, refresh } = useLoad(
    () => api.receipts({ status: missing ? "" : status, memberId: memberId || undefined, from, to, missingReceipt: missing || undefined }),
    [status, missing, memberId, from, to]
  );

  const active = (f: { key: string; missing: boolean }) => (missing ? f.missing : !f.missing && status === f.key);
  const pick = (f: { key: string; missing: boolean }) => {
    setMissing(f.missing);
    setStatus(f.key);
  };

  return (
    <div>
      <PageHeader title="Receipts" subtitle="Every receipt and what each channel pays." actions={<Button onClick={() => navigate("/snap")}>Snap receipts</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            onClick={() => pick(f)}
            aria-pressed={active(f)}
            className={`chip border px-3 py-1.5 ${active(f) ? "border-brand-600 bg-brand-600 text-white" : "border-stone-200 bg-white text-ink-soft"}`}
          >
            {f.label}
          </button>
        ))}
        <select aria-label="Family member" className="input-base w-auto py-1.5" value={memberId} onChange={(e) => setMemberId(e.target.value ? Number(e.target.value) : "")}>
          <option value="">Everyone</option>
          {profile?.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <input aria-label="From date" type="date" className="input-base w-auto py-1.5" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input aria-label="To date" type="date" className="input-base w-auto py-1.5" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {error ? (
        <ErrorBanner message={error} onRetry={refresh} />
      ) : loading && !data ? (
        <SkeletonList rows={5} />
      ) : !data || data.receipts.length === 0 ? (
        <EmptyState
          title={missing ? "Nothing waiting for a receipt" : "No receipts here"}
          body={
            missing
              ? "Every hand-added entry has its receipt attached. Possible relief becomes confirmed when a receipt is attached."
              : "Upload receipts on the Snap page, or try the example receipts."
          }
          action={<Button onClick={() => navigate("/snap")}>Snap receipts</Button>}
        />
      ) : (
        <ul className="card divide-y divide-stone-100">
          {data.receipts.map((r) => (
            <li key={r.id}>
              <a href={`#/receipts/${r.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-stone-50">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-stone-100">
                  {r.fileUrl && !(r.fileName ?? "").toLowerCase().endsWith(".pdf") ? (
                    <img src={r.fileUrl} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[10px] font-bold text-ink-faint">{r.fileUrl ? "PDF" : "—"}</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.merchantName ?? r.fileName ?? `Receipt #${r.id}`}</p>
                  <p className="text-xs text-ink-faint">
                    {formatDate(r.date)} · {r.memberName ?? "—"} · {formatRM(r.totalSen)}
                  </p>
                </div>
                {r.reliefStatus === "possible" && (
                  <span className="chip border border-violet-200 bg-violet-50 text-violet-700" title="Counts as possible relief until a receipt is attached">
                    Possible · needs receipt
                  </span>
                )}
                {r.summary ? (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <span className="chip bg-sky-50 text-sky-700">Ins {formatRM(r.summary.insuranceSen)}</span>
                    <span className="chip bg-emerald-50 text-emerald-700">Co {formatRM(r.summary.companySen)}</span>
                    <span className="chip bg-violet-50 text-violet-700">Tax {formatRM(r.summary.reliefSen)}</span>
                    <span className="chip bg-slate-100 text-slate-700">You {formatRM(r.summary.outOfPocketSen)}</span>
                  </div>
                ) : null}
                {r.reliefStatus === "possible" && <span className="chip bg-brand-600 text-white">Add receipt →</span>}
                <StatusChip status={r.status} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Unused for now — kept for the detail page attach flow. */
export function AttachButton({ receiptId, onAttached }: { receiptId: number; onAttached: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const attach = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await api.attachReceipt(receiptId, file);
      onAttached();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        onChange={(e) => attach(e.target.files?.[0] ?? null)}
      />
      <Button onClick={() => fileInput.current?.click()} disabled={busy}>
        {busy ? "Attaching…" : "Add receipt"}
      </Button>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
