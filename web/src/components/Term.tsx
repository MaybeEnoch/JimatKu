/**
 * Tap-to-explain for tax terms. Every tax word in journey content is wrapped in a
 * <Term k="pcb"> tag; tapping opens the glossary card in the current language.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui";

export interface TermProps {
  /** Glossary key, one of the 15 terms from proposal Appendix A. */
  k: string;
  children?: React.ReactNode;
}

export function Term({ k, children }: TermProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="font-semibold text-brand-700 underline decoration-brand-300 decoration-dotted underline-offset-2 hover:text-brand-800"
        title={t("journey.glossaryTitle")}
      >
        {children ?? t(`glossary.${k}`)}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-700">{t("journey.glossaryTitle")}</p>
            <h3 className="mt-1 text-lg font-extrabold text-ink">{t(`glossary.${k}`)}</h3>
            <p className="mt-2 text-base leading-relaxed text-ink-soft">{t(`glossaryDesc.${k}`)}</p>
            <Button className="mt-4 w-full" onClick={() => setOpen(false)}>
              {t("journey.done")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
