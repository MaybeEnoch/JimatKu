/**
 * EA form decoder (v3 Step 4 "Do"): upload → AI reads (or offline sample fallback) →
 * confirm screen with per-field confidence + tap-to-explain → only confirmed numbers
 * are stored. Manual entry and the built-in sample EA always work offline.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type EaExtractionInput } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { formatRM } from "../lib/format";

/** money fields in display order; employerName handled separately. */
const MONEY_FIELDS: { key: keyof EaExtractionInput; explain: string }[] = [
  { key: "grossSalarySen", explain: "grossSalary" },
  { key: "bonusSen", explain: "bonus" },
  { key: "allowancesSen", explain: "allowances" },
  { key: "otherIncomeSen", explain: "otherIncome" },
  { key: "epfEmployeeSen", explain: "epf" },
  { key: "socsoSen", explain: "socso" },
  { key: "eisSen", explain: "eis" },
  { key: "pcbPaidSen", explain: "pcb" },
  { key: "zakatPaidSen", explain: "zakat" },
];

const LOW_CONFIDENCE = 0.8;

type Screen = "idle" | "parsing" | "confirm" | "saved" | "manual";

interface SavedEa {
  employerName: string | null;
  grossSalarySen: number;
  pcbPaidSen: number;
  source: "sample" | "manual" | "ai";
}

export default function EaDecoder({ saved, onSaved }: { saved: SavedEa | null; onSaved: () => void }) {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>("idle");
  const [error, setError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<EaExtractionInput | null>(null);
  const [confidence, setConfidence] = useState<Record<string, number>>({});
  const [source, setSource] = useState<"ai" | "sample">("ai");
  const [showExplain, setShowExplain] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const parseFile = async (file: File) => {
    setScreen("parsing");
    setError(null);
    try {
      const res = await api.eaParse(file);
      setExtraction(res.extraction);
      setConfidence(res.extraction.confidence ?? {});
      setSource(res.source);
      setScreen("confirm");
    } catch (e) {
      setError((e as Error).message);
      setScreen("idle");
    }
  };

  const useSample = () => {
    setExtraction({
      employerName: "Acme Sdn Bhd",
      grossSalarySen: 5_400_000,
      bonusSen: 0,
      allowancesSen: 0,
      otherIncomeSen: 0,
      epfEmployeeSen: 594_000,
      socsoSen: 0,
      eisSen: 0,
      pcbPaidSen: 120_000,
      zakatPaidSen: 0,
    });
    setConfidence({ employerName: 0.99, grossSalarySen: 0.99, epfEmployeeSen: 0.99, pcbPaidSen: 0.99 });
    setSource("sample");
    setScreen("confirm");
  };

  const startManual = () => {
    setExtraction({
      employerName: "",
      grossSalarySen: 0,
      bonusSen: 0,
      allowancesSen: 0,
      otherIncomeSen: 0,
      epfEmployeeSen: 0,
      socsoSen: 0,
      eisSen: 0,
      pcbPaidSen: 0,
      zakatPaidSen: 0,
    });
    setSource("sample");
    setScreen("manual");
  };

  const confirm = async (viaManual: boolean) => {
    if (!extraction) return;
    try {
      const ya = 2026;
      if (viaManual) await api.eaManual(ya, extraction);
      else await api.eaConfirm(ya, extraction);
      setScreen("saved");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    try {
      await api.eaDelete();
      onSaved();
      setScreen("idle");
      setExtraction(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const setField = (key: keyof EaExtractionInput, value: string | number) => {
    setExtraction((prev) => {
      if (!prev) return prev;
      if (typeof value === "string" && key === "employerName") return { ...prev, employerName: value };
      const sen = Math.max(0, Math.round(Number(value) * 100) || 0);
      return { ...prev, [key]: sen };
    });
  };

  if (saved && (screen === "idle" || screen === "saved")) {
    return (
      <div className="card p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-ink">{t("ea.confirmed")}</h3>
          <Pill tone="success">{source === "ai" ? t("ea.sourceAi") : t("ea.sourceSample")}</Pill>
        </div>
        <p className="mt-1 text-xs text-ink-faint">{t("ea.confirmedNote")}</p>
        <div className="mt-3 space-y-1.5 text-sm">
          <FieldRow label={t("cheatsheet.labels.employment_income")} value={formatRM(saved.grossSalarySen)} />
          <FieldRow label={t("cheatsheet.labels.pcb_paid")} value={formatRM(saved.pcbPaidSen)} />
        </div>
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()}>
            {t("ea.title")}
          </Button>
          <Button size="sm" variant="ghost" onClick={remove}>
            {t("ea.remove")}
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && parseFile(e.target.files[0])}
        />
        {error && <div className="mt-3"><ErrorBanner message={error} onRetry={() => setError(null)} /></div>}
      </div>
    );
  }

  if (screen === "parsing") {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
        <p className="mt-3 text-sm font-semibold text-ink-soft">{t("ea.parsing")}</p>
      </div>
    );
  }

  if ((screen === "confirm" || screen === "manual") && extraction) {
    const isManual = screen === "manual";
    return (
      <div className="card p-5">
        <h3 className="text-base font-extrabold text-ink">{isManual ? t("ea.manualTitle") : t("ea.confirmTitle")}</h3>
        {!isManual && <p className="mt-1 text-xs text-ink-faint">{t("ea.confirmHint")}</p>}
        {source === "sample" && !isManual && (
          <p className="mt-2 rounded-xl bg-amber-50 p-2.5 text-xs font-medium text-amber-700">{t("ea.sampleNote")}</p>
        )}
        {!isManual && (
          <p className="mt-2 rounded-xl bg-stone-50 p-2.5 text-xs text-ink-faint">🔒 {t("ea.privacyNote")}</p>
        )}

        <div className="mt-4 space-y-2">
          <label className="block">
            <span className="label-base">{t("cheatsheet.labels.employer")}</span>
            <input
              className="input-base"
              value={extraction.employerName ?? ""}
              onChange={(e) => setField("employerName", e.target.value)}
            />
          </label>
          {MONEY_FIELDS.map(({ key, explain }) => {
            const conf = confidence[key as string];
            const low = conf != null && conf < LOW_CONFIDENCE;
            return (
              <div key={key} className="flex items-end gap-2">
                <label className="flex-1">
                  <span className={`label-base ${low ? "text-amber-600" : ""}`}>
                    {t(`cheatsheet.labels.${labelKey(key)}`)}
                    {low ? ` · ${t("ea.lowConfidence")}` : ""}
                  </span>
                  <input
                    className={`input-base ${low ? "border-amber-300" : ""}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={((extraction[key] as number) ?? 0) / 100}
                    onChange={(e) => setField(key, e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setShowExplain(explain)}
                  className="mb-2.5 rounded-lg border border-stone-200 px-2 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                >
                  ?
                </button>
              </div>
            );
          })}
        </div>

        <Button className="mt-4 w-full" disabled={!extraction.employerName?.trim() || !extraction.grossSalarySen} onClick={() => confirm(isManual)}>
          {t("actions.confirm")}
        </Button>
        <Button variant="ghost" className="mt-2 w-full" onClick={() => setScreen("idle")}>
          {t("actions.cancel")}
        </Button>

        {showExplain && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-4 backdrop-blur-sm sm:items-center" onClick={() => setShowExplain(null)}>
            <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-extrabold text-ink">{t("ea.whatIsThis")}</h3>
              <p className="mt-2 text-base leading-relaxed text-ink-soft">{t(`ea.fields.${showExplain}`)}</p>
              <Button className="mt-4 w-full" onClick={() => setShowExplain(null)}>
                {t("journey.done")}
              </Button>
            </div>
          </div>
        )}
        {error && <div className="mt-3"><ErrorBanner message={error} onRetry={() => setError(null)} /></div>}
      </div>
    );
  }

  // idle
  return (
    <div className="card p-5">
      <h3 className="text-base font-extrabold text-ink">{t("ea.title")}</h3>
      <p className="mt-1 text-sm text-ink-soft">{t("ea.subtitle")}</p>
      <div
        className="mt-4 cursor-pointer rounded-xl border-2 border-dashed border-stone-300 p-6 text-center transition-colors hover:border-brand-400 hover:bg-brand-50"
        onClick={() => fileInput.current?.click()}
      >
        <p className="text-sm font-semibold text-ink-soft">{t("ea.uploadHint")}</p>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && parseFile(e.target.files[0])}
      />
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={useSample}>
          {t("actions.trySample")}
        </Button>
        <Button variant="secondary" className="flex-1" onClick={startManual}>
          {t("ea.manualEntry")}
        </Button>
      </div>
      <p className="mt-3 text-xs text-ink-faint">🔒 {t("ea.privacyNote")}</p>
      {error && <div className="mt-3"><ErrorBanner message={error} onRetry={() => setError(null)} /></div>}
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-ink-soft">{label}</span>
      <span className="font-bold text-ink">{value}</span>
    </div>
  );
}

/** Map extraction keys to the cheatsheet label keys (shared wording). */
function labelKey(key: keyof EaExtractionInput): string {
  const map: Partial<Record<keyof EaExtractionInput, string>> = {
    grossSalarySen: "employment_income",
    epfEmployeeSen: "epf_employee",
    socsoSen: "socso",
    eisSen: "eis",
    pcbPaidSen: "pcb_paid",
    zakatPaidSen: "zakat_paid",
    bonusSen: "bonus",
    allowancesSen: "allowances",
    otherIncomeSen: "other_income",
  };
  return map[key] ?? "receipt_relief";
}
