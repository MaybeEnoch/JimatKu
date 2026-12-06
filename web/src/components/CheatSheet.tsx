/**
 * Filing-day cheat sheet (v3 special feature 3): ordered values with copy buttons.
 * Print-friendly (window.print + a print stylesheet); labelled "Practice list, not MyTax".
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { CheatsheetResponse } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { formatRM } from "../lib/format";

export default function CheatSheet({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation();
  const [data, setData] = useState<CheatsheetResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.cheatsheet()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const copy = async (id: string, valueSen: number) => {
    // Copy the plain RM number without separators, ready to paste into the form.
    const rm = (valueSen / 100).toFixed(2);
    try {
      await navigator.clipboard.writeText(rm);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
    } catch {
      setCopied(null);
    }
  };

  if (loading) {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }
  if (error) return <ErrorBanner message={error} onRetry={() => setError(null)} />;
  if (!data) return null;

  const outcomeText =
    data.outcome === "refund"
      ? t("cheatsheet.values.refund", { amount: formatRM(data.amountSen) })
      : data.outcome === "pay"
        ? t("cheatsheet.values.pay", { amount: formatRM(data.amountSen) })
        : t("cheatsheet.values.balanced");

  return (
    <div className="space-y-4">
      <div className="card p-5 print:shadow-none">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-ink">{t("cheatsheet.title")}</h3>
            <p className="mt-0.5 text-xs text-ink-faint">{t("cheatsheet.subtitle")}</p>
          </div>
          <Pill tone="warn">{t("cheatsheet.practiceNote")}</Pill>
        </div>
        <p className="mt-2 text-xs font-semibold text-ink-soft">{t("cheatsheet.ya", { ya: data.ya })}</p>

        {!data.hasEa ? (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-700">{t("cheatsheet.noData")}</p>
        ) : (
          <>
            <div className="mt-4 divide-y divide-stone-100">
              {data.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{t(`cheatsheet.labels.${item.id}`)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold tabular-nums text-ink">
                      {formatRM(item.id === "balance_or_refund" ? Math.abs(item.valueSen) : item.valueSen)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copy(item.id, item.valueSen)}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors print:hidden ${
                        copied === item.id
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                          : "border-stone-200 text-brand-700 hover:bg-brand-50"
                      }`}
                    >
                      {copied === item.id ? t("actions.copied") : t("actions.copy")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-xl bg-brand-50 p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-brand-700">{t("cheatsheet.outcome")}</p>
              <p className="mt-0.5 text-base font-extrabold text-ink">{outcomeText}</p>
            </div>
          </>
        )}

        <p className="mt-3 text-xs text-ink-faint">{t("journey.estimateOnly")}</p>
      </div>

      {data.hasEa && (
        <Button variant="secondary" className="w-full print:hidden" onClick={() => window.print()}>
          🖨 {t("actions.print")}
        </Button>
      )}
    </div>
  );
}
