import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Account, type Category, type InstalmentPlan } from "../../api/client";
import AccountSelect from "../../components/AccountSelect";
import { Button, EmptyState, ErrorBanner, Field, Modal, MoneyInput, Pill, ProgressBar, SkeletonList, useConfirm, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { formatDate, formatMoney } from "../../lib/format";
import { categoryLabel, todayIso } from "../../lib/ledger";
import { AddButton, errorText } from "./shared";
import DateInput from "../../components/DateInput";

/** A purchase paid over several months: one transaction per month, the last one takes the rounding. */
export default function InstalmentsSection({ accounts, categories, currencies, onAccountsChanged }: { accounts: Account[]; categories: Category[]; currencies: string[]; onAccountsChanged: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const plans = useLoad(() => api.instalments(), []);
  const [adding, setAdding] = useState<number | null>(null);
  const list = plans.data?.plans ?? [];
  const cur = (p: InstalmentPlan) => accounts.find((a) => a.id === p.accountId)?.currency ?? "MYR";

  const remove = async (p: InstalmentPlan) => {
    if (!(await confirm({ title: t("instalments.deleteTitle"), body: t("instalments.deleteBody", { name: p.name }), confirmLabel: t("money.delete"), danger: true }))) return;
    await api.deleteInstalment(p.id);
    toast.success(t("money.tx.deleted"));
    plans.refresh();
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("instalments.hint")}</p>
      {plans.error && <ErrorBanner message={plans.error} onRetry={plans.refresh} />}
      {plans.loading && !plans.data && <SkeletonList rows={2} />}
      {plans.data && list.length === 0 && <EmptyState title={t("instalments.emptyTitle")} body={t("instalments.emptyBody")} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((p) => (
          <li key={p.id} className="card space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-extrabold text-ink">{p.name}</h4>
                <p className="truncate text-xs text-ink-faint">
                  {t("instalments.perMonth", { amount: formatMoney(p.monthlySen, cur(p)) })} · {p.accountName}
                </p>
              </div>
              {p.done && <Pill tone="success">{t("instalments.done")}</Pill>}
            </div>
            <div>
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-bold tabular-nums text-ink">{t("instalments.progress", { paid: p.paidCount, months: p.months })}</span>
                <span className="tabular-nums text-ink-faint">
                  {formatMoney(p.paidSen, cur(p))} / {formatMoney(p.totalSen, cur(p))}
                </span>
              </div>
              <ProgressBar value={(p.paidCount / p.months) * 100} className={p.done ? "bg-emerald-500" : "bg-brand-500"} height="h-2" />
              {p.nextDate && <p className="mt-1 text-[11px] text-ink-faint">{t("recurring.next", { date: formatDate(p.nextDate) })}</p>}
            </div>
            <button className="text-xs font-bold text-ink-faint hover:text-rose-600" onClick={() => remove(p)}>
              {t("money.delete")}
            </button>
          </li>
        ))}
      </ul>
      <AddButton label={t("instalments.add")} onClick={() => setAdding(Date.now())} />
      {adding !== null && <InstalmentModal key={adding} accounts={accounts} categories={categories} currencies={currencies} onAccountsChanged={onAccountsChanged} onClose={() => setAdding(null)} onSaved={plans.refresh} />}
      {dialog}
    </div>
  );
}

function InstalmentModal({ accounts, categories, currencies, onAccountsChanged, onClose, onSaved }: { accounts: Account[]; categories: Category[]; currencies: string[]; onAccountsChanged: () => void; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const live = accounts.filter((a) => !a.archived);
  const [name, setName] = useState("");
  const [total, setTotal] = useState<number | null>(null);
  const [months, setMonths] = useState("12");
  const [startDate, setStartDate] = useState(todayIso());
  const [accountId, setAccountId] = useState<number | "">(live.find((a) => a.type === "card")?.id ?? live[0]?.id ?? "");
  const [categoryKey, setCategoryKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(months);
  const cats = categories.filter((c) => c.kind === "expense" && !c.archived);
  const cur = live.find((a) => a.id === accountId)?.currency ?? "MYR";

  const save = async () => {
    if (!name.trim()) return setError(t("instalments.needName"));
    if (!total || total <= 0) return setError(t("money.tx.needAmount"));
    if (!Number.isInteger(n) || n < 2 || n > 120) return setError(t("instalments.needMonths"));
    if (!accountId) return setError(t("money.tx.needAccount"));
    setBusy(true);
    try {
      await api.createInstalment({ name: name.trim(), totalSen: total, months: n, startDate, accountId: Number(accountId), categoryKey: categoryKey || null });
      toast.success(t("instalments.added"));
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("instalments.add")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("money.cancel")}
          </Button>
          <Button busy={busy} onClick={save}>
            {t("money.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("instalments.name")} htmlFor="ins-name">
          <input id="ins-name" className="input-base" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t("instalments.namePlaceholder")} autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("instalments.total")}>
            <MoneyInput prefix={cur === "MYR" ? "RM" : cur} valueSen={total} onChangeSen={setTotal} aria-label={t("instalments.total")} />
          </Field>
          <Field label={t("instalments.months")} htmlFor="ins-months">
            <input id="ins-months" className="input-base tabular-nums" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
          </Field>
        </div>
        {total && Number.isInteger(n) && n >= 2 && <p className="text-xs font-semibold text-ink-soft">{t("instalments.preview", { amount: formatMoney(Math.floor(total / n), cur), months: n })}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("money.tx.paidFrom")} htmlFor="ins-acc">
            <AccountSelect id="ins-acc" accounts={live} value={accountId} currencies={currencies} onChange={setAccountId} onAccountsChanged={onAccountsChanged} />
          </Field>
          <Field label={t("money.tx.category")} htmlFor="ins-cat">
            <select id="ins-cat" className="input-base" value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)}>
              <option value="">{t("money.tx.autoCategory")}</option>
              {cats.map((c) => (
                <option key={c.key} value={c.key}>
                  {categoryLabel(t, c.key, categories)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={t("instalments.firstPayment")} htmlFor="ins-start" hint={t("recurring.startsHint")}>
          <DateInput id="ins-start" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
