import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Budget, type Category } from "../../api/client";
import { Button, EmptyState, ErrorBanner, Field, Modal, MoneyInput, ProgressBar, SkeletonList, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { formatRM } from "../../lib/format";
import { categoryLabel } from "../../lib/ledger";
import { AddButton, errorText } from "./shared";

/** Monthly limits per expense category. Amber at 80%, red at 100% of the limit. */
export default function BudgetSection({ categories }: { categories: Category[] }) {
  const { t } = useTranslation();
  const toast = useToast();
  const budgets = useLoad(() => api.budgets(), []);
  const [editing, setEditing] = useState<{ category: string; limit: number | null; n: number } | null>(null);
  const expense = categories.filter((c) => c.kind === "expense" && !c.archived);
  const list = budgets.data?.budgets ?? [];

  const remove = async (b: Budget) => {
    await api.deleteBudget(b.category);
    toast.success(t("budgets.deleted"));
    budgets.refresh();
  };
  const tone = (l: Budget["level"]) => (l === "red" ? "bg-rose-500" : l === "amber" ? "bg-amber-500" : "bg-brand-500");

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("budgets.hint")}</p>
      {budgets.error && <ErrorBanner message={budgets.error} onRetry={budgets.refresh} />}
      {budgets.loading && !budgets.data && <SkeletonList rows={3} />}
      {budgets.data && list.length === 0 && <EmptyState title={t("budgets.emptyTitle")} body={t("budgets.emptyBody")} />}
      <ul className="space-y-3">
        {list.map((b) => (
          <li key={b.category} className={`card p-4 ${b.level === "red" ? "border-rose-300" : b.level === "amber" ? "border-amber-300" : ""}`}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <button className="truncate text-left text-sm font-extrabold text-ink hover:underline" onClick={() => setEditing({ category: b.category, limit: b.limitSen, n: Date.now() })}>
                {categoryLabel(t, b.category, categories)}
              </button>
              <span className="shrink-0 text-xs tabular-nums text-ink-soft">
                {formatRM(b.usedSen)} / {formatRM(b.limitSen)}
              </span>
            </div>
            <ProgressBar value={Math.min(100, (b.usedSen / b.limitSen) * 100)} className={tone(b.level)} height="h-2" />
            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-ink-faint">
              <span>{b.usedSen > b.limitSen ? t("budgets.over", { amount: formatRM(b.usedSen - b.limitSen) }) : t("budgets.left", { amount: formatRM(b.limitSen - b.usedSen) })}</span>
              <button className="hover:text-rose-600" onClick={() => remove(b)}>
                {t("money.delete")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <AddButton label={t("budgets.add")} onClick={() => setEditing({ category: expense.find((c) => !list.some((b) => b.category === c.key))?.key ?? expense[0]?.key ?? "food", limit: null, n: Date.now() })} />
      {editing && <BudgetModal key={editing.n} initial={editing} categories={expense} onClose={() => setEditing(null)} onSaved={budgets.refresh} />}
    </div>
  );
}

function BudgetModal({ initial, categories, onClose, onSaved }: { initial: { category: string; limit: number | null }; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [category, setCategory] = useState(initial.category);
  const [limit, setLimit] = useState<number | null>(initial.limit);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!limit || limit <= 0) return setError(t("budgets.needLimit"));
    try {
      await api.setBudget({ category, limitSen: limit });
      toast.success(t("budgets.saved"));
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("budgets.add")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("money.cancel")}
          </Button>
          <Button onClick={save}>{t("money.save")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("money.tx.category")} htmlFor="bud-cat">
          <select id="bud-cat" className="input-base" value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {categoryLabel(t, c.key, categories)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("budgets.limit")}>
          <MoneyInput valueSen={limit} onChangeSen={setLimit} aria-label={t("budgets.limit")} autoFocus />
        </Field>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
