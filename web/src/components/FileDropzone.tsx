/**
 * Shared multi-file dropzone for the Handbook, Insurance and Snap pages.
 *
 * The parent owns the list of cards (`items`) and moves each through
 * queued -> uploading -> processing -> done | failed. This component handles input
 * (drag and drop, click, keyboard, paste, camera), validation, and the animations.
 */
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { formatBytes } from "../lib/format";
import { CameraIcon, CloudUploadIcon, RefreshIcon, XIcon } from "./Icons";
import { CountUp, useToast } from "./ui";
import { useTranslation } from "react-i18next";

export type DropPhase = "queued" | "uploading" | "processing" | "done" | "failed";

export interface DropItem {
  key: string;
  file?: File;
  name: string;
  sizeBytes: number;
  previewUrl?: string;
  kind: "image" | "pdf";
  phase: DropPhase;
  /** 0-100: upload progress while uploading, API progress while processing. */
  progress: number;
  stage?: string | null;
  error?: string | null;
  /** Shown under the file name when done, e.g. "Taming Sari Dental Clinic · RM480.00". */
  detail?: string | null;
  /** Amber badge instead of green when done ("Needs your check", "Already uploaded"). */
  badge?: string | null;
  /** Rejected before upload (wrong type or too big): no Retry, only remove. */
  invalid?: boolean;
  link?: { label: string; href: string } | null;
  /** Where the file was dropped (client coordinates), for the fly-in animation. */
  origin?: { x: number; y: number } | null;
}

export interface Rejected {
  file: File;
  reason: string;
}

interface Props {
  accept: string[];
  maxFiles: number;
  maxSizeBytes: number;
  items: DropItem[];
  onFilesAdded: (accepted: File[], rejected: Rejected[], origin: { x: number; y: number } | null) => void;
  onRemove: (key: string) => void;
  onRetry?: (key: string) => void;
  onManual?: (key: string) => void;
  /** Allow pasting images from the clipboard while the page is open. */
  enablePaste?: boolean;
  /** Show the "Take photo" button on touch devices. */
  enableCamera?: boolean;
  disabled?: boolean;
  label?: string;
  children?: ReactNode;
}

const TYPE_LABELS: Record<string, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "application/pdf": "PDF",
};

export function kindOf(file: { type: string; name: string }): "image" | "pdf" {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "image";
}

export function validateFiles(files: File[], accept: string[], maxSizeBytes: number): { accepted: File[]; rejected: Rejected[] } {
  const accepted: File[] = [];
  const rejected: Rejected[] = [];
  for (const f of files) {
    const type = f.type || (f.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
    if (!accept.includes(type)) rejected.push({ file: f, reason: `${f.name}: this file type is not supported` });
    else if (f.size > maxSizeBytes) rejected.push({ file: f, reason: `${f.name} is ${formatBytes(f.size)}; the limit is ${formatBytes(maxSizeBytes)}` });
    else accepted.push(f);
  }
  return { accepted, rejected };
}

export default function FileDropzone({
  accept,
  maxFiles,
  maxSizeBytes,
  items,
  onFilesAdded,
  onRemove,
  onRetry,
  onManual,
  enablePaste,
  enableCamera,
  disabled,
  label,
  children,
}: Props) {
  const reduce = useReducedMotion();
  const { t } = useTranslation();
  const toast = useToast();
  const dropLabel = label ?? t("dropzone.label");
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const descId = useId();
  const [dragDepth, setDragDepth] = useState(0);
  const [dragCount, setDragCount] = useState(0);
  const dragging = dragDepth > 0 && !disabled;

  const add = (list: FileList | File[] | null, origin: { x: number; y: number } | null) => {
    if (!list || disabled) return;
    const files = Array.from(list);
    if (files.length === 0) return;
    const room = maxFiles - items.filter((i) => !i.invalid).length;
    if (files.length > room) {
      toast.error(room <= 0 ? t("dropzone.maxFiles", { count: maxFiles }) : room === 1 ? t("dropzone.roomFiles", { room, count: maxFiles }) : t("dropzone.roomFilesPlural", { room, count: maxFiles }));
    }
    const { accepted, rejected } = validateFiles(files.slice(0, Math.max(0, room)), accept, maxSizeBytes);
    onFilesAdded(accepted, rejected, origin);
  };

  // Window-level counter so moving over child elements does not flicker the drag state.
  useEffect(() => {
    if (disabled) return;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      setDragDepth((d) => d + 1);
      setDragCount(e.dataTransfer?.items.length ?? 0);
    };
    const leave = (e: DragEvent) => hasFiles(e) && setDragDepth((d) => Math.max(0, d - 1));
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragDepth(0);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [disabled]);

  useEffect(() => {
    if (!enablePaste || disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        add(files, null);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const counts = useMemo(() => {
    const valid = items.filter((i) => !i.invalid);
    return {
      total: valid.length,
      ready: valid.filter((i) => i.phase === "done" && !i.badge).length,
      review: valid.filter((i) => i.phase === "done" && i.badge).length,
      reading: valid.filter((i) => i.phase === "uploading" || i.phase === "processing" || i.phase === "queued").length,
      failed: valid.filter((i) => i.phase === "failed").length,
    };
  }, [items]);

  // First success in a batch gets confetti; announce every success.
  const seenDone = useRef(new Set<string>());
  const [confettiKey, setConfettiKey] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (items.length === 0) {
      seenDone.current.clear();
      return;
    }
    for (const it of items) {
      if (it.phase === "done" && !seenDone.current.has(it.key)) {
        if (seenDone.current.size === 0 && !reduce) setConfettiKey(it.key);
        seenDone.current.add(it.key);
        setAnnounce(`${it.detail ?? it.name} ${it.badge ? "needs your check" : "ready for review"}`);
      }
    }
  }, [items, reduce]);

  const typeList = [...new Set(accept.map((a) => TYPE_LABELS[a] ?? a))].join(", ");

  return (
    <div className="space-y-4">
      <motion.button
        type="button"
        disabled={disabled}
        aria-describedby={descId}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          setDragDepth(0);
          add(e.dataTransfer.files, { x: e.clientX, y: e.clientY });
        }}
        animate={reduce ? undefined : { scale: dragging ? 1.02 : 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 22 }}
        className={`group relative w-full rounded-2xl px-6 py-10 text-center transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-200 disabled:opacity-60 ${
          dragging ? "dz-glow border-2 border-brand-500 bg-brand-50" : "dz-marching border-2 border-transparent bg-stone-50/60 hover:bg-brand-50/50"
        }`}
      >
        <motion.div
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${dragging ? "bg-brand-600 text-white" : "bg-brand-100 text-brand-700"}`}
          animate={reduce ? undefined : dragging ? { y: -8, rotate: -6 } : { y: [0, -4, 0] }}
          transition={dragging ? { type: "spring", stiffness: 300, damping: 15 } : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        >
          {dragging ? <CloudUploadIcon className="h-7 w-7" /> : <CameraIcon className="h-7 w-7" />}
        </motion.div>
        <p className="mt-3 text-sm font-semibold text-ink">{dragging ? t("dropzone.dropToAdd", { count: dragCount || "" }) : dropLabel}</p>
        <p id={descId} className="mt-1 text-xs text-ink-faint">
          {typeList} · {t("dropzone.fileTypes", { count: maxFiles })} · {formatBytes(maxSizeBytes)} each
        </p>
      </motion.button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept.join(",")}
        className="hidden"
        onChange={(e) => {
          add(e.target.files, null);
          e.target.value = "";
        }}
      />
      {(enableCamera || children) && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {enableCamera && (
            <>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft hover:border-brand-400 hover:text-brand-700 md:hidden"
                onClick={() => cameraRef.current?.click()}
                disabled={disabled}
              >
                <CameraIcon className="h-5 w-5" /> {t("dropzone.takePhoto")}
              </button>
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  add(e.target.files, null);
                  e.target.value = "";
                }}
              />
            </>
          )}
          {children}
        </div>
      )}

      {counts.total > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft shadow-card">
          <span>
            <CountUp value={counts.total} /> file{counts.total === 1 ? "" : "s"}
          </span>
          <span className="text-emerald-700">
            <CountUp value={counts.ready} /> ready
          </span>
          {counts.review > 0 && (
            <span className="text-amber-700">
              <CountUp value={counts.review} /> need{counts.review === 1 ? "s" : ""} review
            </span>
          )}
          {counts.reading > 0 && (
            <span className="text-sky-700">
              <CountUp value={counts.reading} /> reading
            </span>
          )}
          {counts.failed > 0 && (
            <span className="text-rose-600">
              <CountUp value={counts.failed} /> failed
            </span>
          )}
        </div>
      )}

      <motion.ul layout className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <AnimatePresence initial={false}>
          {items.map((item, index) => (
            <FileCard
              key={item.key}
              item={item}
              index={index}
              reduce={!!reduce}
              confetti={confettiKey === item.key}
              onRemove={() => onRemove(item.key)}
              onRetry={onRetry && !item.invalid ? () => onRetry(item.key) : undefined}
              onManual={onManual && !item.invalid ? () => onManual(item.key) : undefined}
            />
          ))}
        </AnimatePresence>
      </motion.ul>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
    </div>
  );
}

function FileCard({
  item,
  index,
  reduce,
  confetti,
  onRemove,
  onRetry,
  onManual,
}: {
  item: DropItem;
  index: number;
  reduce: boolean;
  confetti: boolean;
  onRemove: () => void;
  onRetry?: () => void;
  onManual?: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  // Fly in from the drop point: offset toward the cursor, measured once on mount.
  const [offset] = useState(() => {
    if (!item.origin) return { x: 0, y: 24 };
    return { x: Math.max(-160, Math.min(160, (item.origin.x - window.innerWidth / 2) * 0.4)), y: -60 };
  });
  const failed = item.phase === "failed";
  const done = item.phase === "done";

  return (
    <motion.li
      ref={ref}
      layout
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6, x: offset.x, y: offset.y }}
      animate={
        reduce
          ? { opacity: 1 }
          : failed
            ? { opacity: 1, scale: 1, x: [0, -6, 6, -4, 4, 0], y: 0 }
            : { opacity: 1, scale: 1, x: 0, y: 0 }
      }
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6, transition: { duration: 0.2 } }}
      transition={
        failed && !reduce
          ? { x: { duration: 0.45 }, default: { type: "spring", stiffness: 260, damping: 22 } }
          : { type: "spring", stiffness: 260, damping: 22, delay: reduce ? 0 : Math.min(index, 12) * 0.06 }
      }
      className={`relative overflow-hidden rounded-2xl border bg-white shadow-card ${
        failed ? "border-rose-300" : done && !item.badge ? "flash-green border-emerald-200" : done ? "border-amber-200" : "border-stone-200"
      }`}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-stone-100">
        {item.kind === "image" && item.previewUrl ? (
          <img src={item.previewUrl} alt="" className="h-full w-full object-cover object-top" />
        ) : (
          <PdfThumb />
        )}
        {item.phase === "processing" && !reduce && <div className="scan-beam" />}
        {(item.phase === "uploading" || item.phase === "queued") && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
            <ProgressRing value={item.phase === "queued" ? 0 : item.progress} />
          </div>
        )}
        {done && (
          <div className="absolute right-2 top-2">
            <CheckBadge amber={!!item.badge} />
          </div>
        )}
        {confetti && <Confetti />}
        <button
          type="button"
          onClick={onRemove}
          className="absolute left-2 top-2 rounded-full bg-white/90 p-1 text-ink-faint shadow hover:text-rose-600"
          aria-label={`Remove ${item.name}`}
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-1 p-2.5">
        <p className="truncate text-xs font-bold text-ink" title={item.name}>
          {item.name}
        </p>
        {item.phase === "processing" ? (
          <div className="space-y-1.5">
            <AnimatePresence mode="wait">
              <motion.p
                key={item.stage ?? "reading"}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="text-[11px] font-semibold text-sky-700"
              >
                {item.stage ?? "Reading"}…
              </motion.p>
            </AnimatePresence>
            <div className="shimmer h-2 w-3/4 rounded" />
          </div>
        ) : done ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }} className="space-y-1">
            {item.detail && <p className="truncate text-[11px] text-ink-soft">{item.detail}</p>}
            {item.badge && <span className="chip bg-amber-100 text-amber-800">{item.badge}</span>}
            {item.link && (
              <a href={item.link.href} className="block text-[11px] font-semibold text-brand-700 hover:underline">
                {item.link.label}
              </a>
            )}
          </motion.div>
        ) : failed ? (
          <div className="space-y-1.5">
            <p className="text-[11px] leading-snug text-rose-600">{item.error ?? "Something went wrong"}</p>
            {(onRetry || onManual) && (
              <div className="flex flex-wrap gap-1.5">
                {onRetry && (
                  <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">
                    <RefreshIcon className="h-3 w-3" /> Retry
                  </button>
                )}
                {onManual && (
                  <button type="button" onClick={onManual} className="rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-semibold text-ink-soft hover:bg-stone-200">
                    Enter manually
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-ink-faint">
            {formatBytes(item.sizeBytes)} · {item.phase === "queued" ? "Waiting" : "Uploading"}
          </p>
        )}
      </div>
      {item.phase === "processing" && (
        <div className="h-1 w-full bg-stone-100">
          <motion.div className="h-1 bg-sky-500" initial={{ width: 0 }} animate={{ width: `${item.progress}%` }} transition={{ duration: 0.5 }} />
        </div>
      )}
    </motion.li>
  );
}

function ProgressRing({ value }: { value: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="relative h-14 w-14">
      <svg viewBox="0 0 48 48" className="h-14 w-14 -rotate-90">
        <circle cx="24" cy="24" r={r} fill="none" stroke="#e7e5e4" strokeWidth="4" />
        <motion.circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="#10b07c"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          animate={{ strokeDashoffset: c - (pct / 100) * c }}
          transition={{ duration: 0.2 }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-ink">{Math.round(pct)}%</span>
    </div>
  );
}

function CheckBadge({ amber }: { amber: boolean }) {
  return (
    <motion.div
      initial={{ scale: 0.4, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 400, damping: 18 }}
      className={`flex h-8 w-8 items-center justify-center rounded-full shadow ${amber ? "bg-amber-500" : "bg-emerald-500"}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {amber ? (
          <motion.path d="M12 7v6M12 17h.01" variants={DRAW} initial="hidden" animate="shown" transition={{ duration: 0.4 }} />
        ) : (
          <motion.path d="M5 12.5l4.5 4.5L19 7.5" variants={DRAW} initial="hidden" animate="shown" transition={{ duration: 0.4 }} />
        )}
      </svg>
    </motion.div>
  );
}

function PdfThumb() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-stone-50 to-stone-200">
      <div className="relative h-20 w-16 rounded-md bg-white shadow-md">
        <div className="absolute right-0 top-0 h-4 w-4 rounded-bl-md bg-stone-200" />
        <div className="space-y-1 px-2 pt-6">
          <div className="h-1 rounded bg-stone-200" />
          <div className="h-1 w-3/4 rounded bg-stone-200" />
          <div className="h-1 rounded bg-stone-200" />
        </div>
        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">PDF</span>
      </div>
    </div>
  );
}

/** pathLength 0 -> 1 draws the stroke; typed loosely because framer-motion's SVG typings reject pathLength here. */
const DRAW = { hidden: { pathLength: 0 }, shown: { pathLength: 1 } } as unknown as Variants;

const CONFETTI_COLOURS = ["#10b07c", "#facc15", "#38bdf8", "#a78bfa", "#fb7185", "#34d399"];

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * Math.PI * 2;
        const dist = 50 + (i % 3) * 18;
        return {
          dx: `${Math.round(Math.cos(angle) * dist)}px`,
          dy: `${Math.round(Math.sin(angle) * dist)}px`,
          rot: `${(i * 67) % 360}deg`,
          color: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
        };
      }),
    []
  );
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} className="confetti-piece" style={{ background: p.color, ["--dx" as string]: p.dx, ["--dy" as string]: p.dy, ["--rot" as string]: p.rot }} />
      ))}
    </div>
  );
}
