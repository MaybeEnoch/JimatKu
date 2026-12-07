/**
 * Monthly statement (v3, proposal 6.6): income vs spending, category bars vs last month,
 * claimed/reimbursed/relief, R7-R8 findings, 3 insights and set-aside-for-tax.
 * Budgets, goals and the CSV import live in Settings and the Accounts tab now.
 * Printable via the browser's Save-as-PDF.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { MonthlyStatement } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { formatRM } from "../lib/format";

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export default function StatementPage() {
  const { t } = useTranslation();
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState<MonthlyStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api.monthlyStatement(month).then(setData).catch((e: Error) => setError(e.message));
  }, [month, reloadKey]);

  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);

  if (error) return <ErrorBanner message={error} onRetry={refresh} />;
  if (!data) {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  const maxCat = Math.max(...data.spendingByCategory.map((c) => Math.max(c.sen, c.prevSen)), 1);

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-ink">{t("statement.title")}</h2>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))}>←</Button>
            <span className="chip bg-stone-100 text-ink">{month}</span>
            <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))}>→</Button>
          </div>
        </div>
        <Button size="sm" variant="secondary" className="mt-2 print:hidden" onClick={() => window.print()}>
          🖨 {t("actions.print")}
        </Button>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <MiniStat label={t("statement.income")} value={formatRM(data.incomeSen)} tone="text-ink" />
          <MiniStat label={t("statement.spent")} value={formatRM(data.totalSpentSen)} tone="text-amber-600" />
          <MiniStat label={t("statement.net")} value={formatRM(data.netSen)} tone={data.netSen >= 0 ? "text-emerald-600" : "text-red-600"} />
        </div>

        {data.setAsideSen != null && data.estimateNote === "balance" && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-700">
            💰 {t("statement.setAside", { amount: formatRM(data.setAsideSen) })}
          </p>
        )}
        {data.estimateNote === "refund" && (
          <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">
            {t("statement.refundNote")}
          </p>
        )}
      </div>

      {data.auditFindings.length > 0 && (
        <div className="card p-5">
          <h3 className="text-sm font-bold text-ink">{t("statement.findings")}</h3>
          <ul className="mt-2 space-y-1.5">
            {data.auditFindings.map((f, i) => (
              <li key={i} className="rounded-xl bg-amber-50 p-2.5 text-sm text-ink">
                {f.rule === "R7"
                  ? t("statement.R7", { category: f.values.category, thisMonth: formatRM(Number(f.values.thisMonth)), average: formatRM(Number(f.values.average)) })
                  : t("statement.R8", { merchant: f.values.merchant, count: f.values.count })}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card p-5">
        <h3 className="text-sm font-bold text-ink">{t("statement.byCategory")}</h3>
        {data.spendingByCategory.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">{t("statement.noSpending")}</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {data.spendingByCategory.map((c) => (
              <li key={c.category}>
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-ink">{t(`categories.${c.category}`)}</span>
                  <span className="tabular-nums text-ink-soft">
                    {formatRM(c.sen)}
                    {c.changePercent != null && (
                      <span className={c.changePercent > 0 ? "ml-1.5 text-red-500" : "ml-1.5 text-emerald-600"}>
                        {c.changePercent > 0 ? "↑" : "↓"} {Math.abs(c.changePercent)}%
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${(c.sen / maxCat) * 100}%` }} />
                </div>
                {c.prevSen > 0 && (
                  <p className="mt-0.5 text-[10px] text-ink-faint">
                    {t("statement.lastMonth")}: {formatRM(c.prevSen)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 space-y-1 text-xs text-ink-soft">
          <div className="flex justify-between"><span>{t("statement.claimed")}</span><span className="tabular-nums">{formatRM(data.claimedSen)}</span></div>
          <div className="flex justify-between"><span>{t("statement.reimbursed")}</span><span className="tabular-nums">{formatRM(data.reimbursedSen)}</span></div>
          <div className="flex justify-between"><span>{t("statement.insurance")}</span><span className="tabular-nums">{formatRM(data.insuranceSen)}</span></div>
          <div className="flex justify-between"><span>{t("statement.reliefUsed")}</span><span className="tabular-nums">{formatRM(data.reliefUsedSen)}</span></div>
          <div className="flex justify-between"><span>{t("statement.missingReceipts")}</span><span className="tabular-nums">{data.missingReceiptsCount}</span></div>
        </div>
      </div>

      {data.insights.length > 0 && (
        <div className="card p-5">
          <h3 className="text-sm font-bold text-ink">{t("statement.insights")}</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
            {data.insights.map((ins, i) => {
              const v = ins.values as Record<string, unknown>;
              let text: string;
              if (ins.key === "topCategory") text = t("insight.topCategory", { category: t(`categories.${v.category}`), share: v.share });
              else if (ins.key === "monthOnChange") text = t("insight.monthOnChange", { change: v.change });
              else if (ins.key === "firstMonth") text = t("insight.firstMonth", { total: formatRM(Number(v.total)) });
              else if (ins.key === "missingReceipts") text = t("insight.missingReceipts", { count: v.count });
              else text = t("insight.claimed", { amount: formatRM(Number(v.amount)) });
              return <li key={i}>• {text}</li>;
            })}
          </ul>
          <p className="mt-2 text-[10px] text-ink-faint">{t("statement.insightsNote")}</p>
        </div>
      )}

    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl bg-stone-50 p-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-faint">{label}</p>
      <p className={`text-sm font-extrabold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}
