import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Account, type Category, type RecurringRule, type TxType } from "../../api/client";
import { Button, EmptyState, ErrorBanner, Field, Modal, MoneyInput, Pill, SkeletonList, useConfirm, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { formatDate, formatMoney } from "../../lib/format";
import { categoryLabel, todayIso } from "../../lib/ledger";
import { AddButton, errorText, Row, RowList } from "./shared";

/** Rent, salary, subscriptions: set it once and the transactions appear on their dates. */
export default function RecurringSection({ accounts, categories }: { accounts: Account[]; categories: Category[] }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const rules = useLoad(() => api.recurring(), []);
  const [adding, setAdding] = useState<number | null>(null);
  const list = rules.data?.rules ?? [];
  const cur = (r: RecurringRule) => accounts.find((a) => a.id === r.accountId)?.currency ?? "MYR";

  const toggle = async (r: RecurringRule) => {
    await api.updateRecurring(r.id, { active: !r.active });
    rules.refresh();
  };
  const remove = async (r: RecurringRule) => {
    if (!(await confirm({ title: t("recurring.deleteTitle"), body: t("recurring.deleteBody"), confirmLabel: t("money.delete"), danger: true }))) return;
    await api.deleteRecurring(r.id);
    toast.success(t("money.tx.deleted"));
    rules.refresh();
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("recurring.hint")}</p>
      {rules.error && <ErrorBanner message={rules.error} onRetry={rules.refresh} />}
      {rules.loading && !rules.data && <SkeletonList rows={3} />}
      {rules.data && list.length === 0 && <EmptyState title={t("recurring.emptyTitle")} body={t("recurring.emptyBody")} />}
      {list.length > 0 && (
        <RowList>
          {list.map((r) => (
            <Row
              key={r.id}
              title={
                <>
                  {r.note || (r.category ? categoryLabel(t, r.category, categories) : t(`money.type.${r.type}`))}
                  {!r.active && <span className="ml-2"><Pill tone="neutral">{t("recurring.paused")}</Pill></span>}
                </>
              }
              sub={`${formatMoney(r.amountSen, cur(r))} · ${t(`recurring.freq.${r.frequency}`)} · ${r.type === "transfer" ? `${r.accountName} → ${r.toAccountName}` : r.accountName}${r.nextDate ? ` · ${t("recurring.next", { date: formatDate(r.nextDate) })}` : ""}`}
              trailing={
                <span className="flex shrink-0 gap-1">
                  <button className="rounded-lg px-2 py-1 text-xs font-bold text-ink-soft hover:bg-brand-50" onClick={() => toggle(r)}>
                    {t(r.active ? "recurring.pause" : "recurring.resume")}
                  </button>
                  <button className="rounded-lg px-2 py-1 text-xs font-bold text-ink-faint hover:bg-rose-50 hover:text-rose-600" onClick={() => remove(r)}>
                    {t("money.delete")}
                  </button>
                </span>
              }
            />
          ))}
        </RowList>
      )}
      <AddButton label={t("recurring.add")} onClick={() => setAdding(Date.now())} />
      {adding !== null && <RecurringModal key={adding} accounts={accounts} categories={categories} onClose={() => setAdding(null)} onSaved={rules.refresh} />}
      {dialog}
    </div>
  );
}

function RecurringModal({ accounts, categories, onClose, onSaved }: { accounts: Account[]; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const live = accounts.filter((a) => !a.archived);
  const [type, setType] = useState<TxType>("expense");
  const [amount, setAmount] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | "">(live[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState<number | "">("");
  const [categoryKey, setCategoryKey] = useState("");
  const [note, setNote] = useState("");
  const [frequency, setFrequency] = useState<"weekly" | "monthly" | "yearly">("monthly");
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cats = categories.filter((c) => c.kind === type && !c.archived);
  const from = live.find((a) => a.id === accountId);

  const save = async () => {
    if (!amount || amount <= 0) return setError(t("money.tx.needAmount"));
    if (!accountId) return setError(t("money.tx.needAccount"));
    if (type === "transfer" && !toAccountId) return setError(t("money.tx.needToAccount"));
    setBusy(true);
    try {
      await api.createRecurring({
        type,
        amountSen: amount,
        accountId: Number(accountId),
        toAccountId: type === "transfer" ? Number(toAccountId) : null,
        categoryKey: type === "transfer" ? null : categoryKey || null,
        note: note.trim() || null,
        frequency,
        startDate,
        endDate: endDate || null,
      });
      toast.success(t("recurring.added"));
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
      title={t("recurring.add")}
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
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-stone-100 p-1" role="tablist">
          {(["expense", "income", "transfer"] as const).map((ty) => (
            <button key={ty} type="button" role="tab" aria-selected={type === ty} onClick={() => (setType(ty), setCategoryKey(""))} className={`rounded-xl px-3 py-2 text-sm font-bold ${type === ty ? "bg-brand-600 text-white" : "text-ink-soft"}`}>
              {t(`money.type.${ty}`)}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("money.tx.amount")}>
            <MoneyInput prefix={from && from.currency !== "MYR" ? from.currency : "RM"} valueSen={amount} onChangeSen={setAmount} aria-label={t("money.tx.amount")} autoFocus />
          </Field>
          <Field label={t("recurring.every")} htmlFor="rec-freq">
            <select id="rec-freq" className="input-base" value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)}>
              {(["weekly", "monthly", "yearly"] as const).map((f) => (
                <option key={f} value={f}>
                  {t(`recurring.freq.${f}`)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t(type === "transfer" ? "money.tx.fromAccount" : type === "income" ? "money.tx.intoAccount" : "money.tx.paidFrom")} htmlFor="rec-acc">
            <select id="rec-acc" className="input-base" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
              {live.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {type === "transfer" ? (
            <Field label={t("money.tx.toAccount")} htmlFor="rec-to">
              <select id="rec-to" className="input-base" value={toAccountId} onChange={(e) => setToAccountId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">{t("money.tx.choose")}</option>
                {live.filter((a) => a.id !== accountId).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={t("money.tx.category")} htmlFor="rec-cat">
              <select id="rec-cat" className="input-base" value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)}>
                <option value="">{t("money.tx.autoCategory")}</option>
                {cats.map((c) => (
                  <option key={c.key} value={c.key}>
                    {categoryLabel(t, c.key, categories)}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <Field label={t("money.tx.note")} htmlFor="rec-note">
          <input id="rec-note" className="input-base" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("recurring.notePlaceholder")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("recurring.starts")} htmlFor="rec-start" hint={t("recurring.startsHint")}>
            <input id="rec-start" type="date" className="input-base" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label={t("recurring.ends")} htmlFor="rec-end">
            <input id="rec-end" type="date" className="input-base" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
