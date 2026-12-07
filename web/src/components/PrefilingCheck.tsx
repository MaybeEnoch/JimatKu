/**
 * Pre-filing check (v3 Step 6 gate): rules R1–R6 on the user's own data.
 * Green tick only when no High finding is open. R1 no-receipt findings are
 * grouped into one collapsible row; each offers "I have the paper receipt,
 * I'll upload it later" (pending, never blocks the tick) and Dismiss.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { api } from "../api/client";
import type { PrefilingResponse, PrefilingFinding } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { formatRM } from "../lib/format";
import { navigate } from "../lib/router";

export default function PrefilingCheck({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation();
  const [data, setData] = useState<PrefilingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [r1Expanded, setR1Expanded] = useState(false);

  const load = useCallback(() => {
    api.prefiling(2026)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [refreshKey, load]);

  const dismiss = async (f: PrefilingFinding) => {
    try {
      await api.dismissFinding(f.findingId, data?.ya);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const later = async (f: PrefilingFinding) => {
    try {
      await api.laterFinding(f.findingId, data?.ya);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  // R1s are grouped into one collapsible row; every other rule shows individually.
  const r1s = data.openFindings.filter((f) => f.rule === "R1");
  const others = data.openFindings.filter((f) => f.rule !== "R1");
  const r1TotalSen = r1s.reduce((s, f) => s + Number(f.values.claimed ?? 0), 0);

  return (
    <div className={`card p-5 ${data.greenTick ? "border-emerald-300" : data.openFindings.length ? "border-amber-200" : ""}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-extrabold text-ink">{t("audit.title")}</h3>
        {data.greenTick ? (
          <Pill tone="success">✓ {t("audit.greenTick")}</Pill>
        ) : (
          <Pill tone="warn">{t("audit.attention")}</Pill>
        )}
      </div>

      {data.openFindings.length === 0 && data.pendingCount === 0 ? (
        <p className="mt-2 text-sm font-medium text-emerald-700">{t("audit.passed")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {r1s.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3">
              <button type="button" className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setR1Expanded((v) => !v)}>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-amber-600">
                    {t("audit.r1Group.title", { count: r1s.length })}
                  </p>
                  <p className="mt-0.5 text-sm leading-snug text-ink">
                    {t("audit.r1Group.message", { amount: formatRM(r1TotalSen), count: r1s.length })}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-bold text-amber-700">{r1Expanded ? "▲" : "▼"}</span>
              </button>
              {r1Expanded && (
                <ul className="mt-2 divide-y divide-amber-200 border-t border-amber-200">
                  {r1s.map((f) => (
                    <li key={f.findingId} className="flex items-start justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug text-ink">{findingMessage(f, t)}</p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/receipts/${f.targetId}`)}
                          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                        >
                          {t("audit.fixIt")}
                        </button>
                        <button
                          type="button"
                          onClick={() => later(f)}
                          className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-200"
                        >
                          {t("audit.later")}
                        </button>
                        <button
                          type="button"
                          onClick={() => dismiss(f)}
                          className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-ink-faint hover:bg-white"
                        >
                          {t("audit.dismiss")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {others.map((f) => (
            <div key={f.findingId} className={`rounded-xl p-3 ${f.severity === "high" ? "bg-red-50" : f.severity === "medium" ? "bg-amber-50" : "bg-stone-50"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className={`text-xs font-extrabold uppercase tracking-wide ${f.severity === "high" ? "text-red-600" : f.severity === "medium" ? "text-amber-600" : "text-ink-faint"}`}>
                    {f.rule} · {t(`audit.severity.${f.severity}`)}
                  </p>
                  <p className="mt-0.5 text-sm leading-snug text-ink">{findingMessage(f, t)}</p>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate(`/receipts/${f.targetId}`)}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                  >
                    {t("audit.fixIt")}
                  </button>
                  {f.rule === "R1" && (
                    <button
                      type="button"
                      onClick={() => later(f)}
                      className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-200"
                    >
                      {t("audit.later")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismiss(f)}
                    className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-ink-faint hover:bg-white"
                  >
                    {t("audit.dismiss")}
                  </button>
                </div>
              </div>
            </div>
          ))}

          {data.pendingCount > 0 && (
            <div className="rounded-xl bg-stone-100 p-3">
              <p className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">
                {t("audit.pendingCount", { count: data.pendingCount })}
              </p>
              <ul className="mt-1.5 divide-y divide-stone-200 border-t border-stone-200">
                {data.pendingFindings.map((f) => (
                  <li key={f.findingId} className="flex items-center justify-between gap-2 py-2 text-sm text-ink-soft">
                    <span className="min-w-0 flex-1 truncate">{findingMessage(f, t)}</span>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/receipts/${f.targetId}`)}
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                      >
                        {t("audit.fixIt")}
                      </button>
                      <button
                        type="button"
                        onClick={() => dismiss(f)}
                        className="rounded-lg px-2 py-1 text-[11px] font-semibold text-ink-faint hover:bg-white"
                      >
                        {t("audit.dismiss")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-ink-faint">
        {t("audit.dismissedCount", { count: data.dismissedCount })}
      </p>
    </div>
  );
}

/** Plain-language message per rule, with the finding's values interpolated. */
function findingMessage(f: PrefilingFinding, t: TFunction): string {
  const v = f.values as Record<string, unknown>;
  const money = (x: unknown) => formatRM(Number(x));
  switch (f.rule) {
    case "R1":
      return t("audit.R1.message", { claimed: money(v.claimed) });
    case "R2":
      return t("audit.R2.message", { claimed: money(v.claimed), limit: money(v.limit) });
    case "R3":
      return t("audit.R3.message", { reimbursed: money(v.reimbursed), claimable: money(v.claimable) });
    case "R4":
      return t("audit.R4.message", { date: String(v.date), ya: v.ya });
    case "R5":
      return t("audit.R5.message", { other: v.other });
    case "R6":
      return t("audit.R6.message", { item: String(v.item) });
    default:
      return f.rule;
  }
}
