/**
 * Expense tracker v1: quick-add everyday spending, see the month by category and by day.
 * Entries are manual receipts with a spending category (see server/src/routes/expenses.ts),
 * so they also feed the monthly statement and budgets.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { ExpenseItem, ExpensesResponse } from "../api/client";
import { Button, EmptyState, ErrorBanner, Field, MoneyInput, PageHeader, ProgressBar, SkeletonList, useConfirm, useToast } from "../components/ui";
import { useAppState } from "../lib/appState";
import { formatDate, formatRM } from "../lib/format";
import { navigate } from "../lib/router";

const CATEGORIES = ["food", "groceries", "transport", "medical", "housing", "utilities", "telco_internet", "shopping", "entertainment", "education", "family", "travel", "savings", "other"];

const pad = (n: number) => String(n).padStart(2, "0");
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
};
const LEVEL_BAR: Record<string, string> = { ok: "bg-brand-500", amber: "bg-amber-500", red: "bg-rose-500" };

interface Draft {
  date: string;
  description: string;
  amountSen: number | null;
  category: string; // "" = let the server guess from the description
}
const emptyDraft = (date: string): Draft => ({ date, description: "", amountSen: null, category: "" });

export default function ExpensesPage() {
  const { t } = useTranslation();
  const { version } = useAppState();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<ExpensesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState<Draft>(emptyDraft(todayIso()));
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const descRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    const handle = setTimeout(() => {
      api
        .expenses({ month, category: category || undefined, q: search.trim() || undefined })
        .then((d) => {
          if (!live) return;
          setData(d);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message));
    }, search ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(handle);
    };
  }, [month, category, search, tick, version]);

  const startEdit = (item: ExpenseItem) => {
    setEditing(item.id);
    setDraft({ date: item.date ?? todayIso(), description: item.description, amountSen: item.amountSen, category: item.category === "uncategorised" ? "" : item.category });
    setFormError(null);
    descRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const cancelEdit = () => {
    setEditing(null);
    setDraft(emptyDraft(draft.date));
    setFormError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.amountSen || draft.amountSen < 1) return setFormError(t("expenses.needAmount"));
    if (!draft.description.trim()) return setFormError(t("expenses.needDescription"));
    setSaving(true);
    setFormError(null);
    try {
      const body = { date: draft.date, description: draft.description.trim(), amountSen: draft.amountSen, ...(draft.category ? { category: draft.category } : {}) };
      if (editing !== null) {
        await api.updateExpense(editing, body);
        toast.success(t("expenses.saved"));
      } else {
        await api.addExpense(body);
        toast.success(t("expenses.added"));
      }
      // Show the month the entry landed in, and keep the date for the next one (receipts often come in batches).
      setMonth(draft.date.slice(0, 7));
      setEditing(null);
      setDraft(emptyDraft(draft.date));
      refresh();
      descRef.current?.focus();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: ExpenseItem) => {
    const ok = await confirm({
      title: t("expenses.deleteTitle"),
      body: `${item.description} · ${formatRM(item.amountSen)}`,
      confirmLabel: t("expenses.delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteExpense(item.id);
      if (editing === item.id) cancelEdit();
      toast.success(t("expenses.deleted"));
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const diff = data ? data.totalSen - data.prevTotalSen : 0;
  const maxCat = Math.max(1, ...(data?.byCategory.map((c) => c.sen) ?? [1]));

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("expenses.title")}
        subtitle={t("expenses.subtitle")}
        actions={
          <Button variant="secondary" onClick={() => navigate("/statement")}>
            {t("expenses.statement")}
          </Button>
        }
      />

      <form onSubmit={submit} className="card space-y-3 p-4">
        <h3 className="font-bold text-ink">{editing !== null ? t("expenses.editEntry") : t("expenses.addTitle")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("expenses.amount")} htmlFor="exp-amount">
            <MoneyInput id="exp-amount" valueSen={draft.amountSen} onChangeSen={(sen) => setDraft((d) => ({ ...d, amountSen: sen }))} placeholder="0.00" />
          </Field>
          <Field label={t("expenses.date")} htmlFor="exp-date">
            <input id="exp-date" type="date" className="input-base" required value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </Field>
        </div>
        <Field label={t("expenses.description")} htmlFor="exp-desc">
          <input
            id="exp-desc"
            ref={descRef}
            className="input-base"
            maxLength={120}
            placeholder={t("expenses.descriptionPlaceholder")}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </Field>
        <Field label={t("expenses.category")} htmlFor="exp-cat" hint={draft.category === "" ? t("expenses.categoryAuto") : undefined}>
          <select id="exp-cat" className="input-base" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
            <option value="">{t("expenses.categoryGuess")}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </Field>
        {formError && <p className="text-sm font-medium text-rose-600">{formError}</p>}
        <div className="flex gap-2">
          <Button type="submit" busy={saving}>
            {editing !== null ? t("expenses.save") : t("expenses.add")}
          </Button>
          {editing !== null && (
            <Button type="button" variant="ghost" onClick={cancelEdit}>
              {t("expenses.cancel")}
            </Button>
          )}
        </div>
      </form>

      <div className="card p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" aria-label={t("expenses.prevMonth")} onClick={() => setMonth(shiftMonth(month, -1))}>
              ←
            </Button>
            <span className="chip bg-stone-100 text-ink">{month}</span>
            <Button size="sm" variant="ghost" aria-label={t("expenses.nextMonth")} onClick={() => setMonth(shiftMonth(month, 1))}>
              →
            </Button>
          </div>
          {data && <p className="text-xs text-ink-faint">{t("expenses.count", { count: data.count })}</p>}
        </div>
        {error ? (
          <div className="mt-3">
            <ErrorBanner message={error} onRetry={refresh} />
          </div>
        ) : !data ? (
          <SkeletonList rows={3} />
        ) : (
          <>
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">{t("expenses.spent")}</p>
            <p className="text-3xl font-extrabold tabular-nums text-ink">{formatRM(data.totalSen)}</p>
            {data.prevTotalSen > 0 && (
              <p className={`text-xs font-semibold ${diff > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                {diff === 0 ? t("expenses.sameAsLast") : t(diff > 0 ? "expenses.moreThanLast" : "expenses.lessThanLast", { amount: formatRM(Math.abs(diff)) })}
              </p>
            )}

            {data.byCategory.length > 0 && (
              <ul className="mt-4 space-y-2.5">
                {data.byCategory.map((c) => {
                  const active = category === c.category;
                  return (
                    <li key={c.category}>
                      <button
                        type="button"
                        onClick={() => setCategory(active ? "" : c.category)}
                        aria-pressed={active}
                        className={`w-full rounded-xl p-2 text-left transition-colors ${active ? "bg-brand-50" : "hover:bg-stone-50"}`}
                      >
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-semibold text-ink">{t(`categories.${c.category}`)}</span>
                          <span className="tabular-nums text-ink-soft">
                            {formatRM(c.sen)}
                            <span className="ml-1.5 text-xs text-ink-faint">{c.sharePercent}%</span>
                          </span>
                        </div>
                        <ProgressBar value={c.sen} max={maxCat} className={LEVEL_BAR[c.level ?? "ok"]} />
                        {c.budgetLimitSen !== null && (
                          <p className={`mt-0.5 text-[11px] ${c.level === "red" ? "font-semibold text-rose-600" : c.level === "amber" ? "font-semibold text-amber-600" : "text-ink-faint"}`}>
                            {t("expenses.ofBudget", { limit: formatRM(c.budgetLimitSen) })}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input className="input-base max-w-xs flex-1" type="search" placeholder={t("expenses.search")} aria-label={t("expenses.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        {category && (
          <button type="button" onClick={() => setCategory("")} className="chip border border-brand-200 bg-brand-50 text-brand-700">
            {t(`categories.${category}`)} ✕
          </button>
        )}
      </div>

      {data && data.days.length === 0 && (
        <EmptyState
          title={category || search ? t("expenses.noMatch") : t("expenses.emptyTitle")}
          body={category || search ? undefined : t("expenses.emptyBody")}
        />
      )}

      {data?.days.map((day) => (
        <section key={day.date} className="card p-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-bold text-ink">{formatDate(day.date)}</h3>
            <span className="text-sm font-semibold tabular-nums text-ink-soft">{formatRM(day.totalSen)}</span>
          </div>
          <ul className="divide-y divide-stone-100">
            {day.items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{item.description || "—"}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
                    <span className="chip bg-stone-100 py-0.5 text-ink-soft">{t(`categories.${item.category}`)}</span>
                    {item.hasFile && (
                      <a href={`#/receipts/${item.id}`} className="font-semibold text-brand-700 hover:underline">
                        {t("expenses.receipt")}
                      </a>
                    )}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatRM(item.amountSen)}</span>
                {item.editable ? (
                  <div className="flex shrink-0 gap-0.5">
                    <Button size="sm" variant="ghost" onClick={() => startEdit(item)}>
                      {t("expenses.edit")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove(item)}>
                      {t("expenses.delete")}
                    </Button>
                  </div>
                ) : (
                  <a href={`#/receipts/${item.id}`} className="shrink-0 text-xs font-semibold text-brand-700 hover:underline">
                    {t("expenses.open")}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {dialog}
    </div>
  );
}
