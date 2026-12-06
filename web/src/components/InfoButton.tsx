/**
 * Small "i" button: click/tap opens a short explanation. Content can be one
 * paragraph or several — pass an array and each becomes its own line for
 * easier reading. Tap-outside closes on touch.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function InfoButton({ text, paragraphs }: { text?: string; paragraphs?: string[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Tap-outside closes the popover on touch.
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("touchstart", close);
    };
  }, [open]);

  const lines = paragraphs ?? (text ? [text] : []);

  return (
    <div ref={wrapRef} className="relative inline-flex" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={t("common.info")}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-stone-300 text-[10px] font-extrabold text-ink-faint transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700"
      >
        i
      </button>
      {open && (
        <div
          role="tooltip"
          className="absolute bottom-full left-1/2 z-40 mb-2 w-64 -translate-x-1/2 rounded-xl border border-stone-200 bg-white p-3 text-xs leading-relaxed text-ink-soft shadow-pop sm:w-72"
        >
          <div className="space-y-2">
            {lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-2 block w-full rounded-lg bg-stone-100 py-1.5 text-[11px] font-bold text-ink-soft hover:bg-stone-200 sm:hidden"
          >
            {t("journey.done")}
          </button>
        </div>
      )}
    </div>
  );
}
