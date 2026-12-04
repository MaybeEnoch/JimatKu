import { useRef, useState } from "react";
import { api, type CheckResponse, type Profile, type Receipt } from "../api/client";
import ResultCard from "../components/ResultCard";

const CATEGORIES = ["dental", "medical", "optical", "wellness"] as const;

interface Props {
  profile: Profile;
  onChecked: () => void;
}

/**
 * Three-step flow: pick photo → review/correct extraction → check.
 * Checking always saves unsaved corrections first; invalid edits surface
 * as errors instead of being silently dropped.
 */
export default function UploadPage({ profile, onChecked }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [patient, setPatient] = useState(profile.name);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [check, setCheck] = useState<CheckResponse | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editCategory, setEditCategory] = useState("");

  const resetResult = () => {
    setReceipt(null);
    setCheck(null);
    setError("");
  };

  const onPickFile = (f: File | null) => {
    setFile(f);
    resetResult();
  };

  const useDemoReceipt = async () => {
    try {
      const res = await fetch("/demo/dental-receipt.png");
      const blob = await res.blob();
      onPickFile(new File([blob], "dental-receipt.png", { type: "image/png" }));
    } catch {
      setError("Could not load the demo receipt image.");
    }
  };

  const submit = async () => {
    if (!file) {
      setError("Pick a receipt photo first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api.uploadReceipt(file, patient);
      setReceipt(r);
      setEditAmount(String(r.amount));
      setEditCategory(r.category);
      setCheck(null);
      // Not checked yet: the user reviews the extraction first.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Save dirty fields; returns the updated receipt. Invalid input throws. */
  const saveCorrections = async (): Promise<Receipt> => {
    if (!receipt) throw new Error("no receipt");
    const patch: { amount?: number; category?: string } = {};
    const amountStr = editAmount.trim();
    if (amountStr !== String(receipt.amount)) {
      if (!/^\d+(\.\d{1,2})?$/.test(amountStr) || Number(amountStr) <= 0) {
        throw new Error(`invalid amount "${amountStr}" — enter a positive RM value (max 2 decimals)`);
      }
      patch.amount = Number(amountStr);
    }
    if (editCategory !== receipt.category) patch.category = editCategory;
    if (Object.keys(patch).length === 0) return receipt;
    return api.patchReceipt(receipt.id, patch);
  };

  const runCheck = async () => {
    if (!receipt) return;
    setBusy(true);
    setError("");
    try {
      // Dirty fields must be saved before the financially consequential check.
      const updated = await saveCorrections();
      setReceipt(updated);
      const c = await api.checkReceipt(updated.id);
      setCheck(c);
      onChecked();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveOnly = async () => {
    setBusy(true);
    setError("");
    try {
      const updated = await saveCorrections();
      setReceipt(updated);
      // Correction invalidated pending reservations and the saved card:
      // clear the stale result and refresh shared dashboard data.
      setCheck(null);
      onChecked();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isDirty =
    receipt !== null &&
    (editAmount.trim() !== String(receipt.amount) || editCategory !== receipt.category);
  const lowConfidence = receipt !== null && (receipt.confidence ?? 0) < 0.9;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Snap a receipt</h2>
        <p className="mt-1 text-sm text-slate-500">
          We'll check it against your company benefits, insurance, and tax relief at once.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">Receipt photo</label>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm text-slate-500
                file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-white
                hover:file:bg-slate-700"
            />
            {file && <p className="mt-1 text-xs text-slate-400">Selected: {file.name}</p>}
            {!file && (
              <button
                type="button"
                onClick={useDemoReceipt}
                className="mt-2 text-xs text-emerald-700 hover:underline"
              >
                Use demo receipt (RM180 dental)
              </button>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">Who was it for?</label>
            <select
              value={patient}
              onChange={(e) => setPatient(e.target.value)}
              className="mt-1 block w-full rounded-md border-slate-300 border px-3 py-2 text-sm"
            >
              {profile.family_members.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-4">
          <button
            onClick={submit}
            disabled={busy}
            className="rounded-md bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {busy ? "Reading receipt…" : "Read my receipt"}
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      </section>

      {receipt && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
            Review what we read
          </h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <p className="font-medium text-slate-900">{receipt.merchant}</p>
              <p className="text-xs text-slate-400">
                {receipt.date} · for {receipt.patient}
                {receipt.confidence !== null && ` · ${Math.round(receipt.confidence * 100)}% confident`}
              </p>
              {lowConfidence && (
                <p className="mt-1 text-xs text-amber-600">
                  Low confidence — please check the details below before claiming.
                </p>
              )}
              {isDirty && (
                <p className="mt-1 text-xs text-amber-600">
                  Unsaved changes — they'll be saved when you check.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Amount (RM)</label>
              <input
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                inputMode="decimal"
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Category</label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm capitalize"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} className="capitalize">
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button
              onClick={saveOnly}
              disabled={busy || !isDirty}
              className="rounded-md border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Save correction
            </button>
            <button
              onClick={runCheck}
              disabled={busy}
              className="rounded-md bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? "Checking…" : "Check my benefits"}
            </button>
          </div>
        </section>
      )}

      {check && <ResultCard check={check} />}
    </div>
  );
}
