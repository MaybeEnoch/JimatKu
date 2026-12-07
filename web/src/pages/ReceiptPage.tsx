import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, policyApi, type Catalog, type PolicyDocument, type ReceiptPatch } from "../api/client";
import type { CompanyPolicy, InsurancePolicy } from "../api/policyTypes";
import type { ReceiptDetail, ReviewIssue } from "../api/types";
import DocumentViewer from "../components/DocumentViewer";
import { CameraIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, PlusIcon, TrashIcon } from "../components/Icons";
import { ChannelCard, CoverageBanner, LineItemBreakdown, NextSteps, TaxCard, Waterfall } from "../components/ResultView";
import { Button, ErrorBanner, Field, MoneyInput, Notice, SkeletonCard, Spinner, StatusChip, useConfirm, useToast } from "../components/ui";
import { useAppState, useLoad } from "../lib/appState";
import { formatDate, formatRM } from "../lib/format";
import { navigate } from "../lib/router";
import { usePolling } from "../lib/usePolling";
import DateInput from "../components/DateInput";

const PAYER_NAME = { insurance: "Insurance", company: "Your company" } as const;

const DOC_TYPES = [
  ["receipt", "Receipt"],
  ["tax_invoice", "Tax invoice"],
  ["official_receipt", "Official receipt"],
  ["hospital_bill", "Hospital bill"],
  ["quotation", "Quotation (not proof of payment)"],
  ["payment_slip", "Payment slip (not proof of payment)"],
  ["not_a_receipt", "Not a receipt"],
] as const;

const FLAGS = [
  ["prescribed", "Prescribed"],
  ["accidentRelated", "Accident"],
  ["cosmetic", "Cosmetic"],
  ["seriousDisease", "Serious disease"],
  ["cancerTreatment", "Cancer treatment"],
  ["panelProvider", "Panel clinic"],
  ["registeredProvider", "Registered provider"],
] as const;

interface ItemDraft {
  description: string;
  quantity: number;
  unitPriceSen: number | null;
  amountSen: number | null;
  expenseType: string;
  flags: Record<string, boolean>;
  confidence: number;
  userEdited: boolean;
}

interface Draft {
  documentType: string;
  merchantName: string;
  merchantRegNo: string;
  receiptNo: string;
  date: string;
  dischargeDate: string;
  patientMemberId: number | null;
  payerName: string;
  diagnosis: string;
  discountSen: number | null;
  taxSen: number | null;
  roundingSen: number | null;
  totalSen: number | null;
  preApprovalConfirmed: boolean;
  totalMismatchAccepted: boolean;
  lineItems: ItemDraft[];
}

function draftFrom(r: ReceiptDetail): Draft {
  return {
    documentType: r.documentType ?? "receipt",
    merchantName: r.merchantName ?? "",
    merchantRegNo: r.merchantRegNo ?? "",
    receiptNo: r.receiptNo ?? "",
    date: r.date ?? "",
    dischargeDate: r.dischargeDate ?? "",
    patientMemberId: r.patientMemberId,
    payerName: r.payerName ?? "",
    diagnosis: r.diagnosis ?? "",
    discountSen: r.discountSen,
    taxSen: r.taxSen,
    roundingSen: r.roundingSen,
    totalSen: r.totalSen,
    preApprovalConfirmed: r.preApprovalConfirmed,
    totalMismatchAccepted: r.totalMismatchAccepted,
    lineItems: r.lineItems.map((li) => ({
      description: li.description,
      quantity: li.quantity,
      unitPriceSen: li.unitPriceSen,
      amountSen: li.amountSen,
      expenseType: li.expenseType,
      flags: { ...(li.flags as Record<string, boolean>) },
      confidence: li.confidence,
      userEdited: li.userEdited,
    })),
  };
}

function patchFrom(d: Draft, acknowledgeWarnings: boolean): ReceiptPatch {
  const t = (s: string) => (s.trim() === "" ? null : s.trim());
  const body: ReceiptPatch = {
    documentType: d.documentType,
    merchantName: t(d.merchantName),
    merchantRegNo: t(d.merchantRegNo),
    receiptNo: t(d.receiptNo),
    dischargeDate: t(d.dischargeDate),
    patientMemberId: d.patientMemberId,
    payerName: t(d.payerName),
    diagnosis: t(d.diagnosis),
    discountSen: d.discountSen,
    taxSen: d.taxSen,
    roundingSen: d.roundingSen,
    preApprovalConfirmed: d.preApprovalConfirmed,
    totalMismatchAccepted: d.totalMismatchAccepted,
    lineItems: d.lineItems.map((li) => ({
      description: li.description.trim() || "Item",
      quantity: Math.max(1, Math.round(li.quantity) || 1),
      unitPriceSen: li.unitPriceSen ?? li.amountSen ?? 0,
      amountSen: li.amountSen ?? 0,
      expenseType: li.expenseType,
      flags: Object.fromEntries(Object.entries(li.flags).filter(([, v]) => v)),
    })),
  };
  if (d.date) body.date = d.date;
  if (d.totalSen != null) body.totalSen = d.totalSen;
  if (acknowledgeWarnings) body.acknowledgeWarnings = true;
  return body;
}

export default function ReceiptPage({ id }: { id: number }) {
  const toast = useToast();
  const { profile } = useAppState();
  const { data: receipt, error, loading, refresh, setData } = useLoad(() => api.receipt(id), [id]);
  const policies = useLoad(() => Promise.all([policyApi("company").active(), policyApi("insurance").active(), policyApi("company").catalog()]), []);
  const [editing, setEditing] = useState(false);

  const processing = receipt?.status === "uploaded" || receipt?.status === "extracting";
  usePolling(
    () => api.receipt(id),
    (r) => {
      if (r.status !== "uploaded" && r.status !== "extracting") {
        setData(r);
        return true;
      }
      return false;
    },
    !!processing
  );

  if (loading && !receipt) return <SkeletonCard />;
  if (error || !receipt) return <ErrorBanner message={error ?? "Receipt not found"} onRetry={refresh} />;

  const [company, insurance, catalog] = policies.data ?? [null, null, null];
  const documents = [...(company?.documents ?? []), ...(insurance?.documents ?? [])];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="#/receipts" className="text-xs font-semibold text-brand-700 hover:underline">
            ← All receipts
          </a>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{receipt.merchantName ?? (receipt.extractionSource === "manual" ? "New receipt" : receipt.fileName ?? "Receipt")}</h2>
          <p className="text-sm text-ink-soft">
            {formatDate(receipt.date)} · {receipt.memberName ?? "Who was this for?"} · {formatRM(receipt.totalSen)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip status={receipt.status} />
          <BatchNav receipt={receipt} />
        </div>
      </div>

      {processing ? (
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <Spinner className="h-8 w-8 text-brand-600" />
          <p className="font-bold">{receipt.stage ?? "Reading receipt"}…</p>
          <p className="text-sm text-ink-soft">ILMU AI is reading this receipt. This page updates by itself.</p>
        </div>
      ) : receipt.status === "checked" && receipt.currentCheck && !editing ? (
        <ResultMode
          receipt={receipt}
          documents={documents}
          claimsEmail={(company?.config as CompanyPolicy | null)?.employer.claimsEmail ?? null}
          insuranceChannels={(insurance?.config as InsurancePolicy | null)?.claimRules.channels ?? []}
          ratePercent={profile?.user.marginalTaxRatePercent ?? null}
          onEdit={() => setEditing(true)}
          onChanged={refresh}
        />
      ) : (
        <ReviewMode
          key={`${receipt.id}-${receipt.status}-${receipt.createdAt}`}
          receipt={receipt}
          catalog={catalog}
          onSaved={(r) => {
            setData(r);
            setEditing(false);
          }}
          onChecked={() => {
            setEditing(false);
            refresh();
            toast.success("Benefits checked");
          }}
        />
      )}
    </div>
  );
}

function BatchNav({ receipt }: { receipt: ReceiptDetail }) {
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    if (!receipt.batchId) return;
    api
      .batch(receipt.batchId)
      .then((b) => setIds(b.items.map((i) => i.receiptId).filter((x): x is number => x != null)))
      .catch(() => setIds([]));
  }, [receipt.batchId]);
  const idx = ids.indexOf(receipt.id);
  if (ids.length < 2 || idx < 0) return null;
  return (
    <div className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-1 py-0.5 text-xs font-semibold text-ink-soft">
      <button type="button" disabled={idx === 0} className="rounded-lg p-1.5 hover:bg-stone-100 disabled:opacity-30" onClick={() => navigate(`/receipts/${ids[idx - 1]}`)} aria-label="Previous receipt">
        <ChevronLeftIcon className="h-4 w-4" />
      </button>
      Receipt {idx + 1} of {ids.length}
      <button
        type="button"
        disabled={idx === ids.length - 1}
        className="rounded-lg p-1.5 hover:bg-stone-100 disabled:opacity-30"
        onClick={() => navigate(`/receipts/${ids[idx + 1]}`)}
        aria-label="Next receipt"
      >
        <ChevronRightIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Result mode
// ---------------------------------------------------------------------------

function ResultMode({
  receipt,
  documents,
  claimsEmail,
  insuranceChannels,
  ratePercent,
  onEdit,
  onChanged,
}: {
  receipt: ReceiptDetail;
  documents: PolicyDocument[];
  claimsEmail: string | null;
  insuranceChannels: string[];
  ratePercent: number | null;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const result = receipt.currentCheck!;
  const payers = result.order.filter((c): c is "insurance" | "company" => c !== "tax");

  const claim = async (id: number, status: "submitted" | "paid") => {
    setBusy(id);
    try {
      await api.updateClaim(id, { status });
      toast.success(status === "submitted" ? "Marked as submitted" : "Marked as paid");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const relief = async (id: number, status: "kept" | "filed") => {
    setBusy(-id);
    try {
      await api.updateRelief(id, status);
      toast.success(status === "kept" ? "Receipt marked as kept" : "Marked as filed");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-5">
        <CoverageBanner result={result} />
        <div data-tour="split">
          <Waterfall result={result} />
        </div>
        <div>
          <h2 className="mb-3 px-1 text-xs font-bold uppercase tracking-widest text-ink-faint">Channel by channel</h2>
          <div data-tour="why" className="grid gap-3 md:grid-cols-2">
            {payers.map((p) => (
              <ChannelCard key={p} channel={p} outcome={result.channels[p]} documents={documents} />
            ))}
          </div>
          <div className="mt-3">
            <TaxCard tax={result.channels.tax} ratePercent={ratePercent} />
          </div>
          <p className="mt-3 px-4 text-center text-xs font-medium text-ink-faint">
            {payers.length > 1
              ? `${PAYER_NAME[payers[0]]} pays first, then ${PAYER_NAME[payers[1]].toLowerCase()} covers what is left. LHDN relief applies to what you paid yourself.`
              : "LHDN relief applies to what you paid yourself."}
          </p>
        </div>
        <NextSteps
          claims={receipt.claims}
          reliefs={receipt.taxReliefRecords}
          claimsEmail={claimsEmail}
          insuranceChannels={insuranceChannels}
          onClaim={claim}
          onRelief={relief}
          busy={busy}
        />
        <LineItemBreakdown result={result} />
        <p className="text-[11px] text-ink-faint">
          Checked {new Date(result.checkedAt).toLocaleString()} · check v{result.checkVersion}. {result.disclaimer}
        </p>
      </div>
      <section className="card space-y-3 p-5">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Your receipt</h3>
        {receipt.fileUrl ? (
          <DocumentViewer url={receipt.fileUrl} name={receipt.fileName} />
        ) : (
          <div>
            <p className="mb-2 text-sm text-ink-soft">
              This entry was added by hand. Its relief only counts at tax time once the receipt is attached.
            </p>
            <AttachReceipt receiptId={receipt.id} onAttached={onChanged} />
          </div>
        )}
        {receipt.locked ? (
          <Notice tone="info">A claim was submitted or the relief was kept for this receipt, so it can no longer be edited.</Notice>
        ) : (
          <Button variant="secondary" className="w-full" onClick={onEdit}>
            <PencilIcon /> Edit receipt
          </Button>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Review mode
// ---------------------------------------------------------------------------

function ReviewMode({
  receipt,
  catalog,
  onSaved,
  onChecked,
}: {
  receipt: ReceiptDetail;
  catalog: Catalog | null;
  onSaved: (r: ReceiptDetail) => void;
  onChecked: () => void;
}) {
  const toast = useToast();
  const { profile } = useAppState();
  const { confirm, dialog } = useConfirm();
  const [d, setD] = useState<Draft>(() => draftFrom(receipt));
  const [issues, setIssues] = useState<ReviewIssue[]>(receipt.reviewIssues);
  const [busy, setBusy] = useState<"save" | "check" | "retry" | "delete" | null>(null);
  const locked = receipt.locked;
  const members = profile?.members ?? [];

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  // The AI sometimes lists a discount as an item: move its amount into the Discount field.
  const itemIsDiscount = (i: number) => {
    const amount = d.lineItems[i]?.amountSen ?? 0;
    setD((x) => ({ ...x, discountSen: (x.discountSen ?? 0) + amount, lineItems: x.lineItems.filter((_, j) => j !== i) }));
    toast.success(`${formatRM(amount)} moved to Discount`);
  };
  const setItem = (i: number, patch: Partial<ItemDraft>) =>
    setD((x) => ({ ...x, lineItems: x.lineItems.map((li, j) => (j === i ? { ...li, ...patch, userEdited: true, confidence: 1 } : li)) }));

  const itemsSum = d.lineItems.reduce((s, li) => s + (li.amountSen ?? 0), 0);
  // Same rule as the server: total = items - discount + tax + rounding, where the discount or
  // the tax may already be inside the item prices.
  const gap = (d.totalSen ?? 0) - itemsSum;
  const [disc, tax, rnd] = [d.discountSen ?? 0, d.taxSen ?? 0, d.roundingSen ?? 0];
  const explained = gap === 0 || [rnd, rnd - disc, rnd + tax, rnd - disc + tax].includes(gap);
  const mismatch = d.totalSen != null && d.lineItems.length > 0 && !explained;
  const errorFor = (path: string) => issues.find((i) => i.path === path)?.message;
  const needsPreApproval = !!errorFor("preApprovalConfirmed") || d.preApprovalConfirmed;
  const printedMatch = receipt.patientNamePrinted
    ? `Printed on receipt: ${receipt.patientNamePrinted}${receipt.patientMemberId ? " (matched)" : ""}`
    : "No name printed, please choose";

  const typeGroups = useMemo(() => {
    const groups = new Map<string, { value: string; label: string }[]>();
    for (const t of catalog?.expenseTypes ?? []) {
      if (!groups.has(t.group)) groups.set(t.group, []);
      groups.get(t.group)!.push(t);
    }
    return [...groups.entries()];
  }, [catalog]);

  const handleError = (e: unknown) => {
    if (e instanceof ApiError && Array.isArray(e.details)) {
      setIssues(e.details as ReviewIssue[]);
      toast.error(e.message);
    } else if (e instanceof ApiError && e.code === "validation_failed" && e.details) {
      toast.error("Some fields are not valid. Check the highlighted fields.");
    } else toast.error((e as Error).message);
  };

  const save = async (andCheck: boolean) => {
    setBusy(andCheck ? "check" : "save");
    try {
      const saved = await api.updateReceipt(receipt.id, patchFrom(d, andCheck));
      setIssues(saved.reviewIssues);
      if (!andCheck) {
        onSaved(saved);
        toast.success("Saved for later");
        return;
      }
      if (saved.status !== "ready") {
        onSaved(saved);
        toast.error("A few things still need your check");
        return;
      }
      await api.confirmReceipt(receipt.id);
      onChecked();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  const retry = async () => {
    setBusy("retry");
    try {
      onSaved(await api.retryReceipt(receipt.id));
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: "Delete this receipt?", body: "Its claims and tax relief records are removed too. This cannot be undone.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    setBusy("delete");
    try {
      await api.deleteReceipt(receipt.id);
      toast.success("Receipt deleted");
      navigate("/receipts");
    } catch (e) {
      handleError(e);
      setBusy(null);
    }
  };

  const outline = (bad: boolean) => (bad ? "border-amber-400 ring-2 ring-amber-100" : "");

  return (
    <div className="grid gap-5">
      <div>
        {receipt.fileUrl ? (
          <DocumentViewer url={receipt.fileUrl} name={receipt.fileName} />
        ) : (
          <AttachReceipt receiptId={receipt.id} onAttached={onSaved} />
        )}
      </div>
      <motion.div initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
        {receipt.extractionSource === "fallback" && <Notice>Offline demo result (ILMU AI not reachable). Values come from the saved example data.</Notice>}
        {receipt.status === "failed" && receipt.error?.message && <ErrorBanner message={receipt.error.message} />}
        {issues.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-bold text-amber-900">Please check</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-amber-900">
              {issues.map((i, k) => (
                <li key={k}>{i.message}</li>
              ))}
            </ul>
          </div>
        )}
        {locked && <Notice tone="info">A claim was submitted for this receipt, so it can no longer be edited.</Notice>}

        <fieldset disabled={locked} className="card space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Who was this for?" error={errorFor("patientMemberId")} hint={printedMatch} htmlFor="patient">
              <select
                id="patient"
                className={`input-base ${outline(!!errorFor("patientMemberId"))}`}
                value={d.patientMemberId ?? ""}
                onChange={(e) => set("patientMemberId", e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Choose a family member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.relationship})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Document type" error={errorFor("documentType")} htmlFor="doctype">
              <select id="doctype" className="input-base" value={d.documentType} onChange={(e) => set("documentType", e.target.value)}>
                {DOC_TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Merchant" htmlFor="merchant">
              <input id="merchant" className="input-base" value={d.merchantName} onChange={(e) => set("merchantName", e.target.value)} />
            </Field>
            <Field label="Registration no." htmlFor="regno">
              <input id="regno" className="input-base" value={d.merchantRegNo} onChange={(e) => set("merchantRegNo", e.target.value)} />
            </Field>
            <Field label="Receipt no." htmlFor="rno">
              <input id="rno" className="input-base" value={d.receiptNo} onChange={(e) => set("receiptNo", e.target.value)} />
            </Field>
            <Field label="Date" error={errorFor("date")} htmlFor="date">
              <DateInput id="date" className={outline(!!errorFor("date"))} value={d.date} onChange={(e) => set("date", e.target.value)} />
            </Field>
            {(d.documentType === "hospital_bill" || d.dischargeDate) && (
              <Field label="Discharge date" htmlFor="discharge">
                <DateInput id="discharge" value={d.dischargeDate} onChange={(e) => set("dischargeDate", e.target.value)} />
              </Field>
            )}
            <Field label="Paid by" htmlFor="payer">
              <input id="payer" className="input-base" value={d.payerName} onChange={(e) => set("payerName", e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Diagnosis" htmlFor="diagnosis">
                <input id="diagnosis" className="input-base" value={d.diagnosis} onChange={(e) => set("diagnosis", e.target.value)} />
              </Field>
            </div>
          </div>
        </fieldset>

        <fieldset disabled={locked} className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-bold">Items</h3>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setD((x) => ({
                  ...x,
                  lineItems: [...x.lineItems, { description: "", quantity: 1, unitPriceSen: null, amountSen: null, expenseType: "other", flags: {}, confidence: 1, userEdited: true }],
                }))
              }
            >
              <PlusIcon className="h-4 w-4" /> Add item
            </Button>
          </div>
          {errorFor("lineItems") && <p className="mb-2 text-xs font-medium text-rose-600">{errorFor("lineItems")}</p>}
          <div className="space-y-3">
            {d.lineItems.map((li, i) => {
              const unsure = li.confidence < 0.7;
              return (
                <div key={i} className={`rounded-xl border p-3 ${unsure ? "border-amber-300 bg-amber-50/40" : "border-stone-200"}`} title={unsure ? "AI unsure: please check this item" : undefined}>
                  <div className="flex items-start gap-2">
                    <input
                      aria-label="Description"
                      className="input-base flex-1"
                      value={li.description}
                      placeholder="Description"
                      onChange={(e) => setItem(i, { description: e.target.value })}
                    />
                    {li.userEdited && <PencilIcon className="mt-3 h-3.5 w-3.5 text-ink-faint" />}
                    <button
                      type="button"
                      className="mt-1.5 rounded-lg p-1.5 text-ink-faint hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => setD((x) => ({ ...x, lineItems: x.lineItems.filter((_, j) => j !== i) }))}
                      aria-label="Remove item"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[70px_1fr_1fr]">
                    <input
                      aria-label="Quantity"
                      type="number"
                      min={1}
                      className="input-base"
                      value={li.quantity}
                      onChange={(e) => setItem(i, { quantity: Number(e.target.value) })}
                    />
                    <MoneyInput aria-label="Unit price" valueSen={li.unitPriceSen} onChangeSen={(v) => setItem(i, { unitPriceSen: v })} />
                    <MoneyInput aria-label="Amount" valueSen={li.amountSen} onChangeSen={(v) => setItem(i, { amountSen: v })} className="col-span-2 sm:col-span-1" />
                  </div>
                  <select
                    aria-label="Category"
                    className={`input-base mt-2 ${unsure ? "border-amber-400" : ""}`}
                    value={li.expenseType}
                    onChange={(e) => setItem(i, { expenseType: e.target.value })}
                  >
                    {typeGroups.length === 0 && <option value={li.expenseType}>{li.expenseType}</option>}
                    {typeGroups.map(([group, types]) => (
                      <optgroup key={group} label={group}>
                        {types.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {FLAGS.map(([f, label]) => {
                      const on = !!li.flags[f];
                      return (
                        <button
                          key={f}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setItem(i, { flags: { ...li.flags, [f]: !on } })}
                          className={`chip border ${on ? "border-brand-500 bg-brand-50 text-brand-800" : "border-stone-200 bg-white text-ink-faint"}`}
                        >
                          {on ? "✓ " : ""}
                          {label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => itemIsDiscount(i)}
                      className="chip border border-dashed border-stone-300 bg-white text-ink-faint"
                    >
                      It's a discount
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 grid gap-3 border-t border-stone-100 pt-4 sm:grid-cols-2">
            <div className="text-sm">
              <p className="text-ink-soft">Items add up to</p>
              <p className="text-lg font-bold tabular-nums">{formatRM(itemsSum)}</p>
            </div>
            <Field label="Printed total" error={errorFor("totalSen") && !d.totalMismatchAccepted ? errorFor("totalSen") : undefined}>
              <MoneyInput valueSen={d.totalSen} onChangeSen={(v) => set("totalSen", v)} />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Discount" hint="Taken off the bill">
              <MoneyInput valueSen={d.discountSen} onChangeSen={(v) => set("discountSen", v)} />
            </Field>
            <Field label="Tax / service charge" hint="SST, added or included">
              <MoneyInput valueSen={d.taxSen} onChangeSen={(v) => set("taxSen", v)} />
            </Field>
            <Field label="Rounding" hint="Negative if rounded down, e.g. -0.02">
              <MoneyInput signed valueSen={d.roundingSen} onChangeSen={(v) => set("roundingSen", v)} />
            </Field>
          </div>
          {mismatch && (
            <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" className="mt-0.5" checked={d.totalMismatchAccepted} onChange={(e) => set("totalMismatchAccepted", e.target.checked)} />
              The items add up to {formatRM(itemsSum)} but the printed total is {formatRM(d.totalSen)}. The printed total is correct.
            </label>
          )}
          {needsPreApproval && (
            <label className="mt-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
              <input type="checkbox" className="mt-0.5" checked={d.preApprovalConfirmed} onChange={(e) => set("preApprovalConfirmed", e.target.checked)} />
              {errorFor("preApprovalConfirmed") ?? "I have written pre-approval for this claim."}
            </label>
          )}
        </fieldset>

        {receipt.warnings.length > 0 && (
          <div className="card p-4">
            <h3 className="text-sm font-bold">Warnings</h3>
            <ul className="mt-1 space-y-1 text-sm text-ink-soft">
              {receipt.warnings.map((w, i) => {
                const dup = /receipt #(\d+)/.exec(w);
                return (
                  <li key={i}>
                    {w}{" "}
                    {dup && (
                      <a className="font-semibold text-brand-700 hover:underline" href={`#/receipts/${dup[1]}`}>
                        Open it
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-ink-faint">Checking your benefits marks these warnings as seen.</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => save(true)} busy={busy === "check"} disabled={locked || busy !== null}>
            Looks right, check my benefits
          </Button>
          <Button variant="secondary" onClick={() => save(false)} busy={busy === "save"} disabled={locked || busy !== null}>
            Save for later
          </Button>
          {receipt.fileUrl && (
            <Button variant="ghost" onClick={retry} busy={busy === "retry"} disabled={locked || busy !== null}>
              Retry AI reading
            </Button>
          )}
          <Button variant="danger" onClick={remove} busy={busy === "delete"} disabled={locked || busy !== null}>
            <TrashIcon /> Delete
          </Button>
        </div>
      </motion.div>
      {dialog}
    </div>
  );
}

/** Hand-added entry with no file yet: attach the receipt so relief becomes confirmed. */
function AttachReceipt({ receiptId, onAttached }: { receiptId: number; onAttached: (r: ReceiptDetail) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();

  const attach = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.attachReceipt(receiptId, file);
      toast.success("Receipt attached");
      onAttached(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          attach(e.dataTransfer.files?.[0] ?? null);
        }}
        className={`flex h-[70vh] min-h-[420px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed transition-colors ${
          dragging ? "border-brand-500 bg-brand-50" : "border-stone-300 bg-stone-50"
        }`}
      >
        {busy ? (
          <>
            <Spinner className="h-8 w-8 text-brand-600" />
            <p className="font-bold">Attaching receipt…</p>
          </>
        ) : (
          <>
            <CameraIcon className="h-10 w-10 text-ink-faint" />
            <p className="font-bold">This entry has no receipt yet</p>
            <p className="max-w-xs text-center text-sm text-ink-soft">
              Possible relief only counts at tax time once the receipt is attached. Drop the photo here, or browse.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => attach(e.target.files?.[0] ?? null)}
            />
            <Button onClick={() => fileInput.current?.click()}>Add receipt</Button>
          </>
        )}
      </div>
      {error && <ErrorBanner message={error} />}
    </div>
  );
}
