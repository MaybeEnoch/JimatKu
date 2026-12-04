import { useRef, useState } from "react";
import { api, type CheckResponse, type Profile, type Receipt } from "../api/client";
import ResultCard from "../components/ResultCard";

interface Props {
  profile: Profile;
  onChecked: () => void;
}

export default function UploadPage({ profile, onChecked }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [patient, setPatient] = useState(profile.name);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [check, setCheck] = useState<CheckResponse | null>(null);

  const onPickFile = (f: File | null) => {
    setFile(f);
    setError("");
    setReceipt(null);
    setCheck(null);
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
      const c = await api.checkReceipt(r.id);
      setCheck(c);
      onChecked();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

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
            className="rounded-md bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {busy ? "Reading receipt…" : "Check my benefits"}
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      </section>

      {receipt && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
            <span className="font-semibold text-slate-900">{receipt.merchant}</span>
            <span className="text-slate-600">RM{receipt.amount}</span>
            <span className="text-slate-500">{receipt.date}</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600 capitalize">
              {receipt.category}
            </span>
            <span className="text-xs text-slate-400">
              for {receipt.patient}
              {receipt.confidence !== null && ` · ${Math.round(receipt.confidence * 100)}% confident`}
            </span>
          </div>
        </section>
      )}

      {check && <ResultCard check={check} />}
    </div>
  );
}
