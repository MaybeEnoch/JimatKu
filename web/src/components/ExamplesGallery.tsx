import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ExampleReceipt } from "../api/types";
import { fileFromUrl } from "../api/upload";
import { SparkleIcon } from "./Icons";
import { Button, ErrorBanner, Modal, Spinner } from "./ui";

/** Modal gallery of the bundled example receipts; "Add" turns them into Files for the dropzone. */
export default function ExamplesGallery({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (files: File[]) => void }) {
  const [examples, setExamples] = useState<ExampleReceipt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || examples) return;
    api
      .examples()
      .then((r) => setExamples(r.examples))
      .catch((e: Error) => setError(e.message));
  }, [open, examples]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const all = examples !== null && selected.size === examples.length;

  const add = async () => {
    if (!examples) return;
    setBusy(true);
    try {
      const chosen = examples.filter((e) => selected.has(e.id));
      const files = await Promise.all(chosen.map((e) => fileFromUrl(e.url, e.fileName)));
      onAdd(files);
      setSelected(new Set());
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Example receipts"
      wide
      footer={
        <>
          <Button variant="secondary" onClick={() => setSelected(all || !examples ? new Set() : new Set(examples.map((e) => e.id)))} disabled={!examples}>
            {all ? "Clear selection" : "Select all"}
          </Button>
          <Button onClick={add} disabled={selected.size === 0} busy={busy}>
            Add {selected.size || ""} to batch
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-ink-soft">Fictional receipts from the demo family. Pick a few to see how JimatKu splits each one between insurance, your company and LHDN tax relief.</p>
      {error && <ErrorBanner message={error} />}
      {!examples && !error && (
        <div className="flex justify-center py-10 text-brand-600">
          <Spinner className="h-8 w-8" />
        </div>
      )}
      {examples && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {examples.map((e, i) => {
            const on = selected.has(e.id);
            const pdf = e.fileName.toLowerCase().endsWith(".pdf");
            return (
              <motion.li key={e.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
                <button
                  type="button"
                  onClick={() => toggle(e.id)}
                  aria-pressed={on}
                  className={`relative block w-full overflow-hidden rounded-2xl border-2 bg-white text-left transition-all ${
                    on ? "border-brand-500 shadow-pop" : e.headline ? "border-amber-300" : "border-stone-200 hover:border-brand-300"
                  }`}
                >
                  {e.headline && (
                    <span className="absolute left-2 top-2 z-10 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase text-amber-950">
                      <SparkleIcon className="h-3 w-3" /> Headline demo
                    </span>
                  )}
                  <span
                    className={`absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-md border-2 text-xs font-bold ${
                      on ? "border-brand-600 bg-brand-600 text-white" : "border-stone-300 bg-white/90"
                    }`}
                    aria-hidden="true"
                  >
                    {on ? "✓" : ""}
                  </span>
                  <div className="aspect-[4/3] overflow-hidden bg-stone-100">
                    {pdf ? (
                      <div className="flex h-full items-center justify-center text-sm font-extrabold text-rose-600">PDF</div>
                    ) : (
                      <img src={e.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                    )}
                  </div>
                  <p className="p-2.5 text-xs font-semibold leading-snug text-ink">{e.title}</p>
                </button>
              </motion.li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
