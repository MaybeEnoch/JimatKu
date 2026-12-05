import { useEffect, useRef, useState } from "react";
import { api, type CheckResponse, type Profile, type Receipt } from "../api/client";
import ResultCard from "../components/ResultCard";
import { Button, ErrorBanner, categoryChipClass } from "../components/ui";
import { CameraIcon, CheckIcon, PencilIcon, SparkleIcon, UploadIcon, XIcon } from "../components/Icons";
import { capitalize, prettyDate, rm } from "../lib/format";

interface Props {
  profile: Profile;
  onChecked: () => void;
}

const CATEGORIES = ["dental", "medical", "optical", "wellness"] as const;

export default function UploadPage({ profile, onChecked }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [patient, setPatient] = useState(profile.name);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [check, setCheck] = useState<CheckResponse | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const onPickFile = (f: File | null) => {
    setFile(f);
    setError("");
    setReceipt(null);
    setCheck(null);
    setEditing(false);
  };

  const useDemoReceipt = async () => {
    try {
      const res = await fetch("/demo/dental-receipt-v2.png");
      const blob = await res.blob();
      onPickFile(new File([blob], "dental-receipt-v2.png", { type: "image/png" }));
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
    <div className="space-y-5">
      <section className="card overflow-hidden">
        <div className="border-b border-stone-100 p-5">
          <h2 className="text-lg font-bold text-ink">Snap a receipt</h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            We'll check it against your company benefits, insurance, and tax relief — all at once.
          </p>
        </div>

        <div className="space-y-5 p-5">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              onPickFile(e.dataTransfer.files?.[0] ?? null);
            }}
          >
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
            />

            {file && preview ? (
              <div className="relative">
                <img
                  src={preview}
                  alt="Receipt preview"
                  className="max-h-64 w-full rounded-xl border border-stone-200 object-contain bg-stone-50"
                />
                <button
                  onClick={() => onPickFile(null)}
                  title="Remove photo"
                  className="absolute right-2 top-2 rounded-full bg-ink/70 p-1.5 text-white backdrop-blur transition-colors hover:bg-rose-600"
                >
                  <XIcon className="h-4 w-4" />
                </button>
                <p className="mt-2 truncate text-center text-xs font-medium text-ink-faint">
                  {file.name}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className={`flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 transition-colors ${
                  dragging
                    ? "border-brand-500 bg-brand-50"
                    : "border-stone-300 bg-stone-50/60 hover:border-brand-400 hover:bg-brand-50/50"
                }`}
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
                  <CameraIcon className="h-7 w-7" />
                </span>
                <span className="text-sm font-semibold text-ink">
                  {dragging ? "Drop it here" : "Take or choose a photo"}
                </span>
                <span className="text-xs text-ink-faint">
                  Drag & drop, or tap — JPG/PNG up to any size
                </span>
              </button>
            )}
          </div>

          {/* Patient picker */}
          <div>
            <label className="label-base">Who was it for?</label>
            <div className="flex flex-wrap gap-2">
              {profile.family_members.map((m) => {
                const active = patient === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPatient(m)}
                    className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition-all ${
                      active
                        ? "border-brand-600 bg-brand-600 text-white shadow-pop"
                        : "border-stone-300 bg-white text-ink-soft hover:border-brand-400 hover:text-brand-700"
                    }`}
                  >
                    {active && <CheckIcon className="h-3.5 w-3.5" />}
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          {error && <ErrorBanner message={error} />}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button
              onClick={submit}
              disabled={busy}
              size="md"
              className="sm:min-w-44 flex-1"
            >
              {busy ? (
                <>
                  <Spinner /> Reading receipt…
                </>
              ) : (
                <>
                  <SparkleIcon className="h-4 w-4" /> Check my benefits
                </>
              )}
            </Button>
            <Button variant="ghost" size="md" onClick={useDemoReceipt} disabled={busy}>
              Use demo receipt (RM450 dental)
            </Button>
          </div>
        </div>
      </section>

      {receipt && check && !editing && (
        <ReceiptSummary receipt={receipt} onEdit={() => setEditing(true)} />
      )}

      {receipt && editing && (
        <ReceiptEditForm
          receipt={receipt}
          family={profile.family_members}
          onSaved={(updated) => {
            setReceipt(updated);
            setEditing(false);
            api
              .checkReceipt(updated.id)
              .then((c) => {
                setCheck(c);
                onChecked();
              })
              .catch((e) => setError((e as Error).message));
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      {check && !editing && <ResultCard check={check} />}
    </div>
  );
}

function ReceiptSummary({ receipt, onEdit }: { receipt: Receipt; onEdit: () => void }) {
  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold text-ink">{receipt.merchant}</span>
            <span className={`chip ${categoryChipClass(receipt.category)}`}>
              {capitalize(receipt.category)}
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            {rm(receipt.amount)} · {prettyDate(receipt.date)} · for {receipt.patient}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onEdit} className="shrink-0">
          <PencilIcon className="h-3.5 w-3.5" /> Fix details
        </Button>
      </div>
      {receipt.confidence !== null && receipt.confidence < 0.8 && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
          Read with {Math.round(receipt.confidence * 100)}% confidence — check the details above and
          fix anything the scanner got wrong.
        </p>
      )}
    </section>
  );
}

function ReceiptEditForm({
  receipt,
  family,
  onSaved,
  onCancel,
}: {
  receipt: Receipt;
  family: string[];
  onSaved: (r: Receipt) => void;
  onCancel: () => void;
}) {
  const [merchant, setMerchant] = useState(receipt.merchant);
  const [amount, setAmount] = useState(String(receipt.amount));
  const [category, setCategory] = useState(receipt.category);
  const [patient, setPatient] = useState(receipt.patient);
  const [date, setDate] = useState(receipt.date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Amount must be a positive number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api.patchReceipt(receipt.id, {
        merchant,
        amount: Math.round(parsed),
        category,
        patient,
        date,
      });
      onSaved(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5">
      <h2 className="text-base font-bold text-ink">Fix receipt details</h2>
      <p className="mt-0.5 text-sm text-ink-soft">
        Correct anything the scanner misread, then re-check your benefits.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label-base" htmlFor="edit-merchant">Merchant</label>
          <input
            id="edit-merchant"
            className="input-base"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
          />
        </div>
        <div>
          <label className="label-base" htmlFor="edit-amount">Amount (RM)</label>
          <input
            id="edit-amount"
            className="input-base"
            type="number"
            min="0"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div>
          <label className="label-base" htmlFor="edit-date">Date</label>
          <input
            id="edit-date"
            className="input-base"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div>
          <label className="label-base" htmlFor="edit-category">Category</label>
          <select
            id="edit-category"
            className="input-base"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {capitalize(c)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-base" htmlFor="edit-patient">Patient</label>
          <select
            id="edit-patient"
            className="input-base"
            value={patient}
            onChange={(e) => setPatient(e.target.value)}
          >
            {family.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <div className="mt-3"><ErrorBanner message={error} /></div>}

      <div className="mt-4 flex gap-3">
        <Button onClick={save} disabled={busy} className="flex-1">
          {busy ? <Spinner /> : <CheckIcon className="h-4 w-4" />} Save & re-check
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
      <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
