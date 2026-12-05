import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { BatchItem, BatchUploadResponse, ConfirmAllResponse } from "../api/types";
import { uploadFiles } from "../api/upload";
import ExamplesGallery from "../components/ExamplesGallery";
import FileDropzone, { kindOf, type DropItem, type Rejected } from "../components/FileDropzone";
import { SparkleIcon } from "../components/Icons";
import { Button, StatusChip, useToast } from "../components/ui";
import { useAppState } from "../lib/appState";
import { formatRM } from "../lib/format";
import { navigate } from "../lib/router";

const ACCEPT = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"];
const MAX_FILES = 20;
const MAX_BYTES = 10 * 1024 * 1024;

type SnapItem = DropItem & { receiptId?: number; batchId?: string; status?: string };

let keySeq = 0;
/** The batch survives navigating to a receipt and back (cleared by a demo reset). */
let snapCache: SnapItem[] = [];
const newKey = () => `f${Date.now().toString(36)}${(keySeq++).toString(36)}`;

/** Map a batch item from the API onto a card. */
function applyBatchItem(item: SnapItem, b: BatchItem): SnapItem {
  const status = b.status;
  if (status === "uploaded" || status === "extracting") {
    return { ...item, status, phase: "processing", stage: b.stage ?? "Reading receipt", progress: b.progress ?? 20 };
  }
  if (status === "failed") return { ...item, status, phase: "failed", error: b.error?.message ?? "Could not read this receipt" };
  const detail = [b.merchantName, b.totalSen != null ? formatRM(b.totalSen) : null].filter(Boolean).join(" · ");
  return {
    ...item,
    status,
    phase: "done",
    progress: 100,
    detail: detail || null,
    badge: status === "needs_review" ? "Needs your check" : null,
    link: item.receiptId ? { label: status === "checked" ? "See result" : "Open", href: `#/receipts/${item.receiptId}` } : null,
  };
}

export default function SnapPage() {
  const toast = useToast();
  const { version } = useAppState();
  const [items, setItems] = useState<SnapItem[]>(() => snapCache);
  const [gallery, setGallery] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [results, setResults] = useState<ConfirmAllResponse | null>(null);
  const urls = useRef<string[]>([]);

  // A reset clears the page.
  const firstVersion = useRef(version);
  useEffect(() => {
    if (version === firstVersion.current) return;
    firstVersion.current = version;
    setItems([]);
    setResults(null);
  }, [version]);
  useEffect(() => {
    snapCache = items;
  }, [items]);
  // Object URLs are kept while the batch is cached; they are freed when cards are removed.
  void urls;

  const update = (key: string, fn: (i: SnapItem) => SnapItem) => setItems((list) => list.map((i) => (i.key === key ? fn(i) : i)));

  const startUpload = useCallback(
    async (batch: SnapItem[]) => {
      const files = batch.map((b) => b.file!);
      setItems((list) => list.map((i) => (batch.some((b) => b.key === i.key) ? { ...i, phase: "uploading", progress: 0 } : i)));
      try {
        const res = await uploadFiles<BatchUploadResponse>("/api/receipts/batch", files, (index, loaded, total) => {
          const key = batch[index]?.key;
          if (key) update(key, (i) => (i.phase === "uploading" ? { ...i, progress: Math.round((loaded / total) * 100) } : i));
        });
        setItems((list) =>
          list.map((i) => {
            const idx = batch.findIndex((b) => b.key === i.key);
            if (idx < 0) return i;
            const r = res.items[idx];
            if (!r) return { ...i, phase: "failed", error: "No response for this file" };
            if (r.status === "duplicate") {
              return {
                ...i,
                phase: "done",
                progress: 100,
                badge: "Already uploaded",
                receiptId: r.duplicateOf,
                link: r.duplicateOf ? { label: `Open receipt #${r.duplicateOf}`, href: `#/receipts/${r.duplicateOf}` } : null,
              };
            }
            return { ...i, receiptId: r.receiptId, batchId: res.batchId, status: r.status, phase: "processing", stage: "Reading receipt", progress: 15 };
          })
        );
      } catch (e) {
        const message = (e as Error).message;
        setItems((list) => list.map((i) => (batch.some((b) => b.key === i.key) ? { ...i, phase: "failed", error: message } : i)));
        toast.error(message);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const addFiles = (accepted: File[], rejected: Rejected[], origin: { x: number; y: number } | null) => {
    setResults(null);
    const fresh: SnapItem[] = accepted.map((f) => {
      const previewUrl = kindOf(f) === "image" ? URL.createObjectURL(f) : undefined;
      if (previewUrl) urls.current.push(previewUrl);
      return { key: newKey(), file: f, name: f.name, sizeBytes: f.size, previewUrl, kind: kindOf(f), phase: "queued", progress: 0, origin };
    });
    const bad: SnapItem[] = rejected.map((r) => ({
      key: newKey(),
      name: r.file.name,
      sizeBytes: r.file.size,
      kind: kindOf(r.file),
      phase: "failed",
      progress: 0,
      error: r.reason,
      invalid: true,
      origin,
    }));
    setItems((list) => [...list, ...fresh, ...bad]);
    if (fresh.length > 0) void startUpload(fresh);
  };

  // Poll every active batch once a second while any card is processing.
  const processingBatches = [...new Set(items.filter((i) => i.phase === "processing" && i.batchId).map((i) => i.batchId!))];
  const pollKey = processingBatches.join(",");
  useEffect(() => {
    if (!pollKey) return;
    let stopped = false;
    const timer = setInterval(async () => {
      for (const batchId of pollKey.split(",")) {
        try {
          const res = await api.batch(batchId);
          if (stopped) return;
          setItems((list) =>
            list.map((i) => {
              if (i.batchId !== batchId || i.receiptId == null) return i;
              const b = res.items.find((x) => x.receiptId === i.receiptId);
              return b ? applyBatchItem(i, b) : i;
            })
          );
        } catch {
          // try again on the next tick
        }
      }
    }, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pollKey]);

  const remove = (key: string) => {
    const item = items.find((i) => i.key === key);
    setItems((list) => list.filter((i) => i.key !== key));
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    if (item?.receiptId && item.batchId && item.status !== "checked") {
      api.deleteReceipt(item.receiptId).catch(() => {});
    }
  };

  const retry = async (key: string) => {
    const item = items.find((i) => i.key === key);
    if (!item) return;
    if (!item.receiptId) {
      if (item.file) void startUpload([{ ...item }]);
      return;
    }
    try {
      await api.retryReceipt(item.receiptId);
      update(key, (i) => ({ ...i, phase: "processing", stage: "Reading receipt", progress: 15, error: null }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const manual = (key: string) => {
    const item = items.find((i) => i.key === key);
    if (item?.receiptId) navigate(`/receipts/${item.receiptId}`);
  };

  const readyIds = items.filter((i) => i.status === "ready" && i.receiptId).map((i) => i.receiptId!);
  const reviewIds = items.filter((i) => i.status === "needs_review" && i.receiptId).map((i) => i.receiptId!);

  const confirmAll = async () => {
    setConfirming(true);
    try {
      const res = await api.confirmAll(readyIds);
      setResults(res);
      const ok = res.results.filter((r) => r.ok).length;
      toast.success(`${ok} receipt${ok === 1 ? "" : "s"} checked`);
      setItems((list) =>
        list.map((i) => {
          const r = res.results.find((x) => x.receiptId === i.receiptId && x.ok);
          return r ? { ...i, status: "checked", link: { label: "See result", href: `#/receipts/${i.receiptId}` } } : i;
        })
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setConfirming(false);
    }
  };

  const exampleButton = (
    <Button variant="secondary" onClick={() => setGallery(true)}>
      <SparkleIcon className="h-4 w-4 text-amber-500" /> Try example receipts
    </Button>
  );

  return (
    <div>
      <section className="card overflow-hidden">
        <div className="border-b border-stone-100 p-5">
          <h2 className="text-lg font-bold text-ink">Snap your receipts</h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            Upload one or many. We check your company benefits, insurance and LHDN tax relief for each, all at once.
          </p>
        </div>
        <div className="p-5">
          <FileDropzone
            accept={ACCEPT}
            maxFiles={MAX_FILES}
            maxSizeBytes={MAX_BYTES}
            items={items}
            onFilesAdded={addFiles}
            onRemove={remove}
            onRetry={retry}
            onManual={manual}
            enablePaste
            enableCamera
          >
            {exampleButton}
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  const r = await api.manualReceipt();
                  navigate(`/receipts/${r.id}`);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              Enter a receipt manually
            </Button>
          </FileDropzone>
          {items.length === 0 && <p className="mt-3 text-center text-xs text-ink-faint">No receipt handy? Use our sample receipts.</p>}
        </div>
      </section>

      <AnimatePresence>
        {(readyIds.length > 0 || reviewIds.length > 0) && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="sticky bottom-24 z-10 mt-5 flex flex-wrap justify-center gap-2 sm:bottom-28 md:bottom-4">
            {reviewIds.length > 0 && (
              <Button variant="secondary" onClick={() => navigate(`/receipts/${reviewIds[0]}`)}>
                Review {reviewIds.length} receipt{reviewIds.length === 1 ? "" : "s"}
              </Button>
            )}
            {readyIds.length > 0 && (
              <Button onClick={confirmAll} busy={confirming}>
                Confirm all ready ({readyIds.length})
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {results && <ConfirmResults results={results} />}

      <ExamplesGallery open={gallery} onClose={() => setGallery(false)} onAdd={(files) => addFiles(files, [], null)} />
    </div>
  );
}

function ConfirmResults({ results }: { results: ConfirmAllResponse }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card mt-6 divide-y divide-stone-100">
      <div className="px-4 py-3">
        <h3 className="font-bold">Checked receipts</h3>
        <p className="text-xs text-ink-faint">Processed in receipt-date order, so earlier receipts use shared limits first.</p>
      </div>
      {results.results.map((r) => (
        <a key={r.receiptId} href={`#/receipts/${r.receiptId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-stone-50">
          <span className="w-24 font-semibold text-ink">Receipt #{r.receiptId}</span>
          {r.ok && r.result ? (
            <>
              <span className="text-sky-700">Insurance {formatRM(r.result.insurancePaysSen)}</span>
              <span className="text-emerald-700">Company {formatRM(r.result.companyPaysSen)}</span>
              <span className="text-slate-700">You pay {formatRM(r.result.outOfPocketSen)}</span>
              <span className="text-violet-700">Relief {formatRM(r.result.reliefSen)}</span>
              <span className="ml-auto">
                <StatusChip status={r.result.channels.company.status} />
              </span>
            </>
          ) : (
            <span className="text-rose-600">{r.error?.message}</span>
          )}
        </a>
      ))}
    </motion.div>
  );
}
