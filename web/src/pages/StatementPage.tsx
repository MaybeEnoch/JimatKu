/**
 * Monthly statement + money management (v3, proposal 6.6): income vs spending,
 * category bars vs last month, claimed/reimbursed/relief, R7-R8 findings, 3 insights,
 * budgets (amber 80% / red 100%), savings goals, set-aside-for-tax, CSV import.
 * Printable via the browser's Save-as-PDF.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { Budget, Goal, MonthlyStatement, ImportPreviewRow } from "../api/client";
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

      <CsvImport onImported={refresh} />
      <Budgets onChange={refresh} />
      <Goals />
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

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

function CsvImport({ onImported }: { onImported: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [map, setMap] = useState({ dateColumn: "", descriptionColumn: "", amountColumn: "", amountSign: "positive_expenses" as "positive_expenses" | "negative_expenses" });
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const pickFile = async (f: File) => {
    setFile(f);
    setCsvText(await f.text());
    setError(null);
    setPreview(null);
    setDone(null);
    const firstLine = (await f.text()).split(/\r?\n/)[0] ?? "";
    const cols = firstLine.split(",").map((c) => c.replace(/"/g, "").trim());
    setHeaders(cols);
    // auto-guess the mapping by name
    const guess = (res: RegExp) => cols.find((c) => res.test(c.toLowerCase())) ?? "";
    setMap({
      dateColumn: guess(/date|tarikh/),
      descriptionColumn: guess(/desc|detail|particular|merchant|keterangan/),
      amountColumn: guess(/amount|amt|jumlah|debit/),
      amountSign: "positive_expenses",
    });
  };

  const analyse = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await api.importCsvPreview({ fileName: file.name, csv: csvText, map });
      setPreview(res.preview);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!file || !preview) return;
    const rows = preview.filter((r) => r.valid && !r.duplicate).map((r) => ({ date: r.date!, description: r.description, amountSen: r.amountSen!, category: r.category }));
    if (rows.length === 0) return;
    setBusy(true);
    try {
      const res = await api.importCsvConfirm({ fileName: file.name, rows });
      setDone(res.imported);
      onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">{t("import.title")}</h3>
        <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)}>
          {open ? "×" : "+"}
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink-faint">{t("import.hint")}</p>
      {!open ? null : done != null ? (
        <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">
          {t("import.done", { count: done })}
        </p>
      ) : (
        <>
          <input
            type="file"
            accept=".csv,text/csv"
            className="mt-3 block w-full text-sm text-ink-soft file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-bold file:text-brand-700"
            onChange={(e) => e.target.files?.[0] && pickFile(e.target.files[0])}
          />
          {file && headers.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(["dateColumn", "descriptionColumn", "amountColumn"] as const).map((k) => (
                <label key={k} className="block">
                  <span className="label-base">{t(`import.${k === "dateColumn" ? "date" : k === "descriptionColumn" ? "description" : "amount"}`)}</span>
                  <select className="input-base" value={map[k]} onChange={(e) => setMap((m) => ({ ...m, [k]: e.target.value }))}>
                    <option value="">—</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {file && <label className="mt-3 block text-sm">{t("import.amountSign")}
            <select className="input-base" value={map.amountSign} onChange={e => { setMap(m => ({ ...m, amountSign: e.target.value as typeof m.amountSign })); setPreview(null); }}>
              <option value="positive_expenses">{t("import.positiveExpenses")}</option>
              <option value="negative_expenses">{t("import.negativeExpenses")}</option>
            </select>
          </label>}
          {file && (
            <Button size="sm" className="mt-3" disabled={!map.dateColumn || !map.descriptionColumn || !map.amountColumn || busy} onClick={analyse}>
              {t("import.analyse")}
            </Button>
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
          {preview && (
            <>
              <ul className="mt-3 max-h-56 divide-y divide-stone-100 overflow-y-auto text-xs">
                {preview.map((r) => (
                  <li key={r.row} className={`flex items-center gap-2 py-1.5 ${!r.valid ? "opacity-50" : ""}`}>
                    <span className="w-16 shrink-0 tabular-nums text-ink-faint">{r.date ?? r.rawDate}</span>
                    <span className="min-w-0 flex-1 truncate text-ink">{r.description}</span>
                    <span className="w-16 shrink-0 text-right tabular-nums text-ink">{r.amountSen != null ? formatRM(r.amountSen) : "?"}</span>
                    <span className="chip shrink-0 bg-stone-100 text-ink-soft">{t(`categories.${r.category}`)}</span>
                    {r.duplicate && <span className="chip shrink-0 bg-amber-100 text-amber-700">{t("import.duplicate")}</span>}
                    {!r.valid && <span className="chip shrink-0 bg-red-100 text-red-600">{t("import.skipped")}</span>}
                  </li>
                ))}
              </ul>
              <Button className="mt-3 w-full" disabled={busy || preview.filter((r) => r.valid && !r.duplicate).length === 0} onClick={confirmImport}>
                {t("import.confirm", { count: preview.filter((r) => r.valid && !r.duplicate).length })}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

const CATEGORIES = ["food", "groceries", "transport", "medical", "housing", "utilities", "telco_internet", "shopping", "entertainment", "education", "family", "travel", "savings", "other"];

function Budgets({ onChange }: { onChange: () => void }) {
  const { t } = useTranslation();
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [category, setCategory] = useState("food");
  const [limit, setLimit] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.budgets().then((r) => setBudgets(r.budgets)).catch(() => setBudgets([]));
  }, []);
  useEffect(load, [load]);

  const add = async () => {
    const sen = Math.round(Number(limit) * 100);
    if (!sen || sen <= 0) return;
    setBusy(true);
    try {
      await api.setBudget({ category, limitSen: sen });
      setLimit("");
      load();
      onChange();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (cat: string) => {
    await api.deleteBudget(cat);
    load();
  };

  const colour = (level: Budget["level"]) => (level === "red" ? "bg-red-500" : level === "amber" ? "bg-amber-500" : "bg-brand-500");
  const barColour = (level: Budget["level"]) => (level === "red" ? "border-red-300 bg-red-50" : level === "amber" ? "border-amber-200 bg-amber-50" : "");

  return (
    <div className="card p-5">
      <h3 className="text-sm font-bold text-ink">{t("budgets.title")}</h3>
      {budgets && budgets.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {budgets.map((b) => (
            <li key={b.category} className={`rounded-xl p-2.5 ${barColour(b.level)}`}>
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-ink">{t(`categories.${b.category}`)}</span>
                <span className="tabular-nums text-ink-soft">
                  {formatRM(b.usedSen)} / {formatRM(b.limitSen)}
                </span>
                <button type="button" className="font-bold text-ink-faint hover:text-red-500" onClick={() => remove(b.category)}>×</button>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200">
                <div className={`h-full rounded-full ${colour(b.level)}`} style={{ width: `${Math.min(100, (b.usedSen / b.limitSen) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <select className="input-base flex-1" value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{t(`categories.${c}`)}</option>
          ))}
        </select>
        <input className="input-base w-28" type="number" inputMode="numeric" min={0} placeholder="RM" value={limit} onChange={(e) => setLimit(e.target.value)} />
        <Button size="sm" disabled={busy || !limit} onClick={add}>{t("actions.save")}</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

function Goals() {
  const { t } = useTranslation();
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.goals().then((r) => setGoals(r.goals)).catch(() => setGoals([]));
  }, []);
  useEffect(load, [load]);

  const add = async () => {
    const sen = Math.round(Number(target) * 100);
    if (!name.trim() || !sen) return;
    setBusy(true);
    try {
      await api.createGoal({ name: name.trim(), targetSen: sen });
      setName("");
      setTarget("");
      load();
    } finally {
      setBusy(false);
    }
  };

  const addSaved = async (g: Goal, rm: number) => {
    const sen = Math.round(rm * 100);
    if (!sen) return;
    await api.updateGoal(g.id, { savedSen: g.savedSen + sen });
    load();
  };

  const remove = async (id: number) => {
    await api.deleteGoal(id);
    load();
  };

  return (
    <div className="card p-5">
      <h3 className="text-sm font-bold text-ink">{t("goals.title")}</h3>
      {goals && goals.length > 0 && (
        <ul className="mt-3 space-y-3">
          {goals.map((g) => (
            <li key={g.id}>
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-ink">{g.name}</span>
                <span className="tabular-nums text-ink-soft">{formatRM(g.savedSen)} / {formatRM(g.targetSen)}</span>
                <button type="button" className="font-bold text-ink-faint hover:text-red-500" onClick={() => remove(g.id)}>×</button>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${g.progressPercent}%` }} />
              </div>
              <div className="mt-1 flex items-center gap-2">
                <Pill tone="info">{g.progressPercent}%</Pill>
                <Button size="sm" variant="ghost" onClick={() => addSaved(g, 100)}>+ RM100</Button>
                <Button size="sm" variant="ghost" onClick={() => addSaved(g, 500)}>+ RM500</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <input className="input-base flex-1" placeholder={t("goals.namePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input-base w-24" type="number" inputMode="numeric" min={0} placeholder="RM" value={target} onChange={(e) => setTarget(e.target.value)} />
        <Button size="sm" disabled={busy || !name.trim() || !target} onClick={add}>{t("actions.save")}</Button>
      </div>
    </div>
  );
}
