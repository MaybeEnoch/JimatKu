/**
 * Company Handbook (#/handbook) and Insurance (#/insurance): one page component,
 * parameterised by kind, each with its own documents, AI extraction and editor.
 */
import { AnimatePresence, Reorder, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, policyApi, type DiffEntry, type ExtractionJob, type PolicyConfig, type PolicyDocument, type PolicyKind } from "../api/client";
import { fileFromUrl, uploadFiles } from "../api/upload";
import FileDropzone, { kindOf, type DropItem, type Rejected } from "../components/FileDropzone";
import { CheckIcon, ExternalIcon, GripIcon, HistoryIcon, SparkleIcon, TrashIcon } from "../components/Icons";
import PolicyEditor from "../components/PolicyEditor";
import { Button, ErrorBanner, Modal, Notice, PageHeader, ProgressBar, SidePanel, SkeletonCard, StatusChip, useConfirm, useToast } from "../components/ui";
import VersionHistory from "../components/VersionHistory";
import { useAppState, useLoad } from "../lib/appState";
import { formatDate, formatRM } from "../lib/format";
import { resolvePath, setAt } from "../lib/paths";
import { policyFieldLabel, policyFeedbackMessage, refreshPolicyReview, revealPolicyField, stabilizePolicyReview } from "../lib/policyFeedback";
import DateInput from "../components/DateInput";

const ACCEPT = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];

const DEMO_FILES: Record<PolicyKind, { label: string; files: string[] }> = {
  company: {
    label: "Use demo handbook (3 files)",
    files: ["/examples/handbook/Acme-Benefits-at-a-Glance-2026.png", "/examples/handbook/Acme-Employee-Handbook-2026-Section7.pdf", "/examples/handbook/Acme-HR-Memo-2026-014-Optical.pdf"],
  },
  insurance: {
    label: "Use demo policy (2 files)",
    files: ["/examples/insurance/MyHealth-Plus-Policy-Schedule-MHP-2025-0048213.pdf", "/examples/insurance/MyHealth-Plus-Policy-Wording.pdf"],
  },
};

const STEPS = ["Preparing documents", "Reading documents with ILMU AI", "Checking the rules", "Comparing with your current settings", "Done"];

function stepIndex(job: ExtractionJob | null): number {
  if (!job) return -1;
  if (job.status === "succeeded") return 4;
  const s = (job.stage ?? "").toLowerCase();
  if (s.includes("compar")) return 3;
  if (s.includes("check") || s.includes("validat") || s.includes("normal")) return 2;
  if (s.includes("read") || s.includes("ilmu") || s.includes("ai")) return 1;
  return 0;
}

let keySeq = 0;

interface Draft {
  versionId: number;
  config: PolicyConfig;
  /** A draft started from scratch is edited in the side panel, every other draft on the page. */
  scratch?: boolean;
}

type PolicyDropItem = DropItem & { documentId?: string };

export default function PolicyPage({ kind }: { kind: PolicyKind }) {
  const papi = useMemo(() => policyApi(kind), [kind]);
  const toast = useToast();
  const { profile } = useAppState();
  const { confirm, dialog } = useConfirm();
  const active = useLoad(() => papi.active(), [kind]);
  const catalog = useLoad(() => papi.catalog(), [kind]);
  const [docs, setDocs] = useState<PolicyDocument[]>([]);
  const [items, setItems] = useState<PolicyDropItem[]>([]);
  const [job, setJob] = useState<ExtractionJob | null>(null);
  const [jobStart, setJobStart] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [panelOpen, setPanelOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);
  const [draftDiff, setDraftDiff] = useState<DiffEntry[] | null>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    if (active.data) setDocs(active.data.documents);
  }, [active.data]);
  useEffect(() => {
    // Switching between Handbook and Insurance starts fresh.
    setItems([]);
    setJob(null);
    setDraft(null);
    setErrors(new Map());
  }, [kind]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // Poll the extraction job.
  const running = job && (job.status === "queued" || job.status === "running");
  useEffect(() => {
    if (!running || !job) return;
    const t = setInterval(async () => {
      try {
        const j = await papi.job(job.id);
        setJob(j.result ? { ...j, result: stabilizePolicyReview(j.result) } : j);
        if (j.status === "succeeded" && j.result) {
          setDraft({ versionId: j.result.draftVersionId, config: j.result.config });
          toast.success(j.usedFallback ? "Read with saved demo results" : "ILMU AI read your documents");
        } else if (j.status === "failed") toast.error(j.error?.message ?? "Reading failed");
      } catch {
        // retry next tick
      }
    }, 1000);
    return () => clearInterval(t);
  }, [running, job, papi, toast]);

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!running || !jobStart) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - jobStart) / 1000)), 500);
    return () => clearInterval(t);
  }, [running, jobStart]);

  if (active.error) return <ErrorBanner message={active.error} onRetry={active.refresh} />;
  if (!active.data || !catalog.data) return <SkeletonCard />;
  const a = active.data;
  const catalogData = catalog.data;
  const title = kind === "company" ? "Company handbook" : "Insurance";

  // ---------- Documents ----------

  const upload = async (files: File[], origin: { x: number; y: number } | null, rejected: Rejected[] = []) => {
    const fresh: DropItem[] = files.map((f) => {
      const previewUrl = kindOf(f) === "image" ? URL.createObjectURL(f) : undefined;
      if (previewUrl) urls.current.push(previewUrl);
      return { key: `d${keySeq++}`, file: f, name: f.name, sizeBytes: f.size, previewUrl, kind: kindOf(f), phase: "uploading", progress: 0, origin };
    });
    const bad: DropItem[] = rejected.map((r) => ({ key: `d${keySeq++}`, name: r.file.name, sizeBytes: r.file.size, kind: kindOf(r.file), phase: "failed", progress: 0, error: r.reason, invalid: true, origin }));
    setItems((l) => [...l, ...fresh, ...bad]);
    if (fresh.length === 0) return;
    try {
      const res = await uploadFiles<{ uploaded: PolicyDocument[]; documents: PolicyDocument[] }>(`/api/policies/${kind}/documents`, files, (i, loaded, total) => {
        const key = fresh[i]?.key;
        setItems((l) => l.map((it) => (it.key === key ? { ...it, progress: Math.round((loaded / total) * 100) } : it)));
      });
      setDocs(res.documents);
      setItems((l) =>
        l.map((it) => {
          const i = fresh.findIndex((f) => f.key === it.key);
          if (i < 0) return it;
          const u = res.uploaded[i];
          return { ...it, phase: "done", progress: 100, documentId: u?.id, detail: u?.title, badge: u?.duplicate ? "Already uploaded" : null };
        })
      );
    } catch (e) {
      setItems((l) => l.map((it) => (fresh.some((f) => f.key === it.key) ? { ...it, phase: "failed", error: (e as Error).message } : it)));
    }
  };

  const useDemo = async () => {
    setBusy("demo");
    try {
      const files = await Promise.all(DEMO_FILES[kind].files.map((u) => fileFromUrl(u, u.split("/").pop()!)));
      await upload(files, null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const saveOrder = async (ordered: PolicyDocument[]) => {
    setDocs(ordered);
    try {
      await Promise.all(ordered.map((d, i) => (d.precedence !== i + 1 ? papi.updateDocument(d.id, { precedence: i + 1 }) : null)));
      setDocs(ordered.map((d, i) => ({ ...d, precedence: i + 1 })));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const updateDoc = async (d: PolicyDocument, patch: { title?: string; issuedOn?: string | null }) => {
    try {
      const saved = await papi.updateDocument(d.id, patch);
      setDocs((l) => l.map((x) => (x.id === d.id ? saved : x)));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const deleteDoc = async (d: PolicyDocument) => {
    const ok = await confirm({ title: `Delete ${d.title}?`, body: "Settings already activated stay as they are.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await papi.deleteDocument(d.id);
      setDocs((l) => l.filter((x) => x.id !== d.id));
      setItems((l) => l.filter((item) => item.documentId !== d.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const removeUpload = async (key: string) => {
    const item = items.find(item => item.key === key);
    if (!item) return;
    if (item.phase === "uploading") {
      toast.info("Wait for the upload to finish before removing this document.");
      return;
    }
    const doc = docs.find(doc => doc.id === item.documentId);
    if (doc) await deleteDoc(doc);
    else setItems(list => list.filter(item => item.key !== key));
  };

  // ---------- Extraction ----------

  const extract = async () => {
    setErrors(new Map());
    try {
      const { jobId } = await papi.extract(docs.map((d) => d.id));
      setJobStart(Date.now());
      setElapsed(0);
      setJob({ id: jobId, kind, status: "queued", stage: "Preparing documents", progress: 0, usedFallback: false });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // ---------- Drafts ----------

  const startDraft = async (from: "active" | "template") => {
    setBusy(from);
    try {
      const v = await papi.createDraft(from);
      setDraft({ versionId: v.id, config: v.config, scratch: from === "template" });
      setPanelOpen(from === "template");
      setJob(null);
      setErrors(new Map());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const showErrors = (e: unknown) => {
    if (e instanceof ApiError && Array.isArray(e.details) && draft) {
      const map = new Map<string, string>();
      for (const d of e.details as { path: string; message: string }[]) map.set((resolvePath(draft.config, d.path) ?? [d.path]).join("."), policyFeedbackMessage(d.message));
      setErrors(map);
      toast.error(e.message);
      const first = [...map.keys()][0];
      if (first) setTimeout(() => revealPolicyField(document, draft.config, first), 50);
      return;
    }
    toast.error((e as Error).message);
  };

  const saveDraft = async (): Promise<boolean> => {
    if (!draft) return false;
    setBusy("save");
    try {
      const saved = await papi.saveDraft(draft.versionId, draft.config);
      setDraft({ versionId: saved.id, config: saved.config, scratch: draft.scratch });
      setDraftDiff(saved.diffVsActive);
      setErrors(new Map());
      setJob(current => current?.result?.draftVersionId === saved.id
        ? { ...current, result: refreshPolicyReview(current.result, saved.config, saved.diffVsActive) }
        : current);
      return true;
    } catch (e) {
      showErrors(e);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const activate = async (recheck: boolean) => {
    if (!draft) return;
    setActivateOpen(false);
    if (!(await saveDraft())) return;
    setBusy("activate");
    try {
      const r = await papi.activate(draft.versionId);
      toast.success(`Version ${r.version} is now active`);
      if (recheck && r.pendingReceiptsAffected > 0) {
        const rc = await api.recheckPending();
        toast.info(`${rc.rechecked} receipt${rc.rechecked === 1 ? "" : "s"} re-checked, ${rc.changed.length} changed`);
      }
      setDraft(null);
      setJob(null);
      active.refresh();
    } catch (e) {
      showErrors(e);
    } finally {
      setBusy(null);
    }
  };

  const resetDemo = async () => {
    const ok = await confirm({ title: "Reset to demo settings?", body: "This activates a new version with the bundled demo settings. Your current version stays in the history.", confirmLabel: "Reset" });
    if (!ok) return;
    try {
      await papi.resetDemo();
      setDraft(null);
      setJob(null);
      active.refresh();
      toast.success("Demo settings restored");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const result = job?.status === "succeeded" ? job.result : undefined;
  const step = stepIndex(job);
  const fillIn = (path: string) => {
    if (!draft) return;
    if (!revealPolicyField(document, draft.config, path)) toast.info("Open the settings editor to add this missing information.");
  };
  const pickConflict = (path: string, value: unknown) => {
    if (!draft) return;
    const resolved = resolvePath(draft.config, path);
    if (!resolved) { toast.info("This item was removed from the draft."); return; }
    setDraft({ ...draft, config: setAt(draft.config, resolved, value) });
    toast.info("Updated the draft");
  };

  const editor = draft && (
    <PolicyEditor
      kind={kind}
      catalog={catalog.data}
      config={draft.config}
      onChange={(config) => setDraft({ ...draft, config })}
      documents={docs}
      errors={errors}
      familyMembers={profile?.members.map((m) => ({ name: m.name, relationship: m.relationship, dob: m.dob })) ?? []}
    />
  );
  const draftActions = (
    <>
      {errors.size > 0 && <span className="mr-auto text-sm font-semibold text-rose-600">{errors.size} field{errors.size === 1 ? "" : "s"} to fix</span>}
      <Button variant="ghost" onClick={() => setDraft(null)}>
        Discard draft
      </Button>
      <Button
        variant="secondary"
        onClick={async () => {
          if (await saveDraft()) toast.success("Draft saved");
        }}
        busy={busy === "save"}
      >
        Save draft
      </Button>
      <Button
        onClick={async () => {
          // Save first so validation errors show before the dialog, and the dialog lists the real changes.
          if (await saveDraft()) setActivateOpen(true);
        }}
        busy={busy === "activate" || busy === "save"}
      >
        Activate
      </Button>
    </>
  );

  return (
    <div className="pb-28">
      <PageHeader
        back={{ href: "#/settings", label: "Settings" }}
        title={title}
        subtitle={kind === "company" ? "Upload your employee handbook and HR memos. ILMU AI turns them into claim rules you can check and edit." : "Upload your policy schedule and wording. ILMU AI reads the limits, co-payments and exclusions."}
      />

      {/* Header card */}
      <div className="card mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-sm font-bold text-ink">{a.summary ?? "No settings yet"}</p>
          <p className="text-xs text-ink-faint">
            {a.version ? `Version ${a.version} · active since ${formatDate(a.activatedAt)} · source: ${a.source === "seed" ? "demo" : a.source}` : "Upload documents or start from scratch"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setHistory(true)}>
            <HistoryIcon className="h-4 w-4" /> Version history
          </Button>
          <Button size="sm" variant="ghost" onClick={resetDemo}>
            Reset to demo settings
          </Button>
        </div>
      </div>

      {/* Documents */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Documents</h3>
        <FileDropzone
          accept={ACCEPT}
          maxFiles={10}
          maxSizeBytes={10 * 1024 * 1024}
          items={items}
          onFilesAdded={(acc, rej, origin) => upload(acc, origin, rej)}
          onRemove={removeUpload}
          label={kind === "company" ? "Drop your handbook, benefit summary and HR memos" : "Drop your policy schedule and wording"}
        >
          <Button variant="secondary" onClick={useDemo} busy={busy === "demo"}>
            <SparkleIcon className="h-4 w-4 text-amber-500" /> {DEMO_FILES[kind].label}
          </Button>
        </FileDropzone>

        {docs.length > 0 && (
          <div className="card p-3">
            <p className="mb-2 px-1 text-xs text-ink-faint" title="Later documents override earlier ones">
              Drag to set precedence. Later documents override earlier ones.
            </p>
            <Reorder.Group axis="y" values={docs} onReorder={setDocs} className="space-y-2">
              {docs.map((d) => (
                <Reorder.Item key={d.id} value={d} onDragEnd={() => saveOrder(docs)} className="relative flex flex-wrap items-center gap-3 overflow-hidden rounded-xl border border-stone-200 bg-white p-2">
                  <GripIcon className="h-5 w-5 cursor-grab text-ink-faint" />
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-stone-100">
                    {d.mime.startsWith("image/") ? <img src={d.fileUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-[10px] font-extrabold text-rose-600">PDF</div>}
                    {running && <div className="scan-beam" />}
                  </div>
                  <input aria-label="Title" className="input-base min-w-[160px] flex-1 py-1.5" defaultValue={d.title} onBlur={(e) => e.target.value.trim() && e.target.value !== d.title && updateDoc(d, { title: e.target.value.trim() })} />
                  <DateInput aria-label="Issued on" compact defaultValue={d.issuedOn ?? ""} onBlur={(e) => (e.target.value || null) !== d.issuedOn && updateDoc(d, { issuedOn: e.target.value || null })} />
                  <a href={d.fileUrl} target="_blank" rel="noreferrer" className="rounded-lg p-2 text-ink-faint hover:bg-stone-100" aria-label={`Open ${d.title}`}>
                    <ExternalIcon className="h-4 w-4" />
                  </a>
                  <button type="button" className="rounded-lg p-2 text-ink-faint hover:bg-rose-50 hover:text-rose-600" onClick={() => deleteDoc(d)} aria-label={`Delete ${d.title}`}>
                    <TrashIcon />
                  </button>
                </Reorder.Item>
              ))}
            </Reorder.Group>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button size="lg" className="sm:w-auto" onClick={extract} disabled={docs.length === 0 || !!running}>
            <SparkleIcon className="h-5 w-5" /> Read with ILMU AI
          </Button>
          <Button variant="secondary" onClick={() => startDraft("active")} busy={busy === "active"} disabled={!a.config}>
            Edit current settings without AI
          </Button>
          {/* Closing the panel keeps the draft, so the same button brings it back. */}
          <Button variant="ghost" onClick={() => (draft?.scratch ? setPanelOpen(true) : startDraft("template"))} busy={busy === "template"}>
            {draft?.scratch ? "Continue your draft" : "Start from scratch"}
          </Button>
        </div>
      </section>

      {/* Extraction stepper */}
      <AnimatePresence>
        {job && (
          <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="card mt-6 p-5">
            <ol className="grid gap-2 sm:grid-cols-5">
              {STEPS.map((s, i) => {
                const done = step > i || job.status === "succeeded";
                const current = step === i && job.status !== "succeeded" && job.status !== "failed";
                return (
                  <li key={s} className="flex items-center gap-2 sm:flex-col sm:items-start">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        done ? "bg-brand-600 text-white" : current ? "bg-brand-100 text-brand-700 ring-2 ring-brand-400" : "bg-stone-100 text-ink-faint"
                      }`}
                    >
                      {done ? <CheckIcon className="h-4 w-4" /> : i + 1}
                    </span>
                    <span className={`text-xs font-semibold ${current ? "text-brand-700" : done ? "text-ink" : "text-ink-faint"}`}>{i === 1 ? `Reading ${docs.length} document${docs.length === 1 ? "" : "s"} with ILMU AI` : s}</span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-4">
              <ProgressBar value={job.status === "succeeded" ? 100 : job.progress} />
              <p className="mt-1 text-xs text-ink-faint">
                {job.stage ?? ""} · {elapsed}s
              </p>
            </div>
            {job.status === "failed" && (
              <div className="mt-3 space-y-2">
                <ErrorBanner message={job.error?.message ?? "Reading failed"} />
                <Button variant="secondary" onClick={() => startDraft("active")}>
                  Edit manually instead
                </Button>
              </div>
            )}
            {job.usedFallback && job.status === "succeeded" && (
              <div className="mt-3">
                <Notice>Offline demo result: ILMU AI was not reachable, so the saved reading of these demo documents was used.</Notice>
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* What the AI found */}
      {result && draft && (
        <section className="mt-6 grid gap-4">
          <div className="card p-4">
            <h3 className="font-bold">Conflicts ({result.conflicts.length})</h3>
            {result.conflicts.length === 0 && <p className="mt-2 text-sm text-ink-faint">The documents agree with each other.</p>}
            {result.conflicts.map((c) => {
              const current = (() => {
                let n: unknown = draft.config;
                const path = resolvePath(draft.config, c.path);
                if (!path) return undefined;
                for (const p of path) n = (n as Record<string, unknown> | undefined)?.[p as string];
                return n;
              })();
              return (
                <div key={c.path} className="mt-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  <p className="text-sm font-semibold">{c.path.replace(/\./g, " › ")}</p>
                  <ul className="mt-2 space-y-1.5">
                    {c.values.map((v, i) => {
                      const doc = docs.find((d) => d.id === v.documentId);
                      const used = JSON.stringify(v.value) === JSON.stringify(current);
                      return (
                        <li key={i} className={`rounded-lg p-2 text-xs ${used ? "bg-white ring-2 ring-brand-400" : "bg-white/60"}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">{typeof v.value === "number" && c.path.endsWith("Sen") ? formatRM(v.value) : String(v.value)}</span>
                            {used ? (
                              <span className="chip bg-brand-100 text-brand-800">Used</span>
                            ) : (
                              <button type="button" className="text-[11px] font-semibold text-brand-700 hover:underline" onClick={() => pickConflict(c.path, v.value)}>
                                Use this
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 text-ink-soft">
                            {doc?.title ?? "Document"}: “{v.quote}”
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-xs text-amber-800">{c.reason}</p>
                </div>
              );
            })}
          </div>
          <div className="card p-4">
            <h3 className="font-bold">Missing ({result.missing.length})</h3>
            {result.missing.length === 0 && <p className="mt-2 text-sm text-ink-faint">Nothing missing.</p>}
            <ul className="mt-2 space-y-2">
              {result.missing.map((m) => (
                <li key={m.path} className="flex items-start justify-between gap-2 text-sm">
                  <div>
                    <p className="font-semibold">{policyFieldLabel(catalogData.entries, draft.config, m.path)}</p>
                    <p className="text-ink-soft">{policyFeedbackMessage(m.message)}</p>
                  </div>
                  <button type="button" className="shrink-0 text-xs font-semibold text-brand-700 hover:underline" onClick={() => fillIn(m.path)}>
                    Fill in
                  </button>
                </li>
              ))}
            </ul>
            {result.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-xs text-amber-800">
                {result.warnings.map((w, i) => (
                  <li key={i} className="flex items-start justify-between gap-2">
                    <span>{w.path && <strong>{policyFieldLabel(catalogData.entries, draft.config, w.path)}: </strong>}{policyFeedbackMessage(w.message)}</span>
                    {w.path && <button type="button" className="shrink-0 font-semibold text-brand-700 hover:underline" onClick={() => fillIn(w.path!)}>Fill in</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card p-4">
            <h3 className="font-bold">Changes vs active ({result.diff.length})</h3>
            {result.diff.length === 0 && <p className="mt-2 text-sm text-ink-faint">Same as your current settings.</p>}
            <ul className="mt-2 space-y-1.5 text-sm">
              {result.diff.map((d) => (
                <li key={d.path}>
                  <span className="font-semibold">{d.label}</span>
                  {d.before != null && d.after != null && (
                    <span className="text-ink-soft">
                      : {d.before} → {d.after}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Editor */}
      {draft && !draft.scratch && (
        <section className="mt-6">
          <div className="mb-3 flex items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">Settings draft</h3>
            <StatusChip status="draft" />
          </div>
          {editor}
        </section>
      )}

      {/* Sticky footer */}
      <AnimatePresence>
        {draft && !draft.scratch && (
          <motion.div initial={{ y: 80 }} animate={{ y: 0 }} exit={{ y: 80 }} className="fixed inset-x-0 bottom-20 z-30 sm:bottom-24 md:bottom-4 md:left-56 lg:left-64">
            <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:max-w-[60vw]">
              <div className="flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-stone-200 bg-white/95 p-3 shadow-card backdrop-blur">
                {draftActions}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <SidePanel
        open={panelOpen && !!draft?.scratch}
        onClose={() => setPanelOpen(false)}
        title={
          <>
            {kind === "company" ? "New company handbook" : "New insurance policy"} <StatusChip status="draft" />
          </>
        }
        footer={draftActions}
      >
        {editor}
      </SidePanel>

      <ActivateDialog open={activateOpen} onClose={() => setActivateOpen(false)} onConfirm={activate} diff={draftDiff} version={a.version} />
      <VersionHistory
        kind={kind}
        open={history}
        onClose={() => setHistory(false)}
        onActivated={() => {
          setHistory(false);
          active.refresh();
        }}
      />
      {dialog}
    </div>
  );
}

function ActivateDialog({
  open,
  onClose,
  onConfirm,
  diff,
  version,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (recheck: boolean) => void;
  diff: DiffEntry[] | null;
  version: number | null;
}) {
  const [recheck, setRecheck] = useState(true);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Activate these settings?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(recheck)}>Activate</Button>
        </>
      }
    >
      <p className="text-sm text-ink-soft">{version ? `This replaces version ${version}. The old version stays in the history.` : "These become your active settings."}</p>
      {diff && diff.length === 0 && <p className="mt-3 text-sm text-ink-faint">No changes from the active settings.</p>}
      {diff && diff.length > 0 && (
        <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto rounded-xl bg-stone-50 p-3 text-sm">
          {diff.map((d) => (
            <li key={d.path}>
              <strong>{d.label}</strong>
              {d.before != null && d.after != null ? `: ${d.before} → ${d.after}` : ""}
            </li>
          ))}
        </ul>
      )}
      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={recheck} onChange={(e) => setRecheck(e.target.checked)} />
        Receipts with pending claims were checked under the old settings. Re-check them now.
      </label>
    </Modal>
  );
}
