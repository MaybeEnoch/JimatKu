import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type Account, type Category, type FeedItem, type TxGroup, type TxType } from "../api/client";
import { categoryLabel, todayIso } from "../lib/ledger";
import { Button, Field, Modal, MoneyInput, useConfirm, useToast } from "./ui";
import DateInput from "./DateInput";

/** Add or edit an expense, income or transfer. Pass `item` to edit; `type` picks the first tab when adding. */
export default function TransactionModal({
  open,
  item,
  type: initialType = "expense",
  accounts,
  categories,
  groups,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: FeedItem | null;
  type?: TxType;
  accounts: Account[];
  categories: Category[];
  groups: TxGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const live = accounts.filter((a) => !a.archived || a.id === item?.accountId || a.id === item?.toAccountId);
  const [type, setType] = useState<TxType>(item?.type ?? initialType);
  const [amount, setAmount] = useState<number | null>(item?.amountSen ?? null);
  const [date, setDate] = useState(item?.date ?? todayIso());
  const [accountId, setAccountId] = useState<number | "">(item?.accountId ?? live[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState<number | "">(item?.toAccountId ?? "");
  const [toAmount, setToAmount] = useState<number | null>(item?.toAmountSen ?? null);
  const [categoryKey, setCategoryKey] = useState<string>(item && item.type !== "transfer" ? item.category : "");
  const [note, setNote] = useState(item?.note ?? "");
  const [groupId, setGroupId] = useState<number | "">(item?.groupId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = accounts.find((a) => a.id === accountId);
  const to = accounts.find((a) => a.id === toAccountId);
  const crossCurrency = type === "transfer" && from && to && from.currency !== to.currency;
  const prefix = (a?: Account) => (!a || a.currency === "MYR" ? "RM" : a.currency);
  const cats = useMemo(() => categories.filter((c) => c.kind === type && (!c.archived || c.key === item?.category)), [categories, type, item]);

  const switchType = (next: TxType) => {
    setType(next);
    setCategoryKey("");
    setError(null);
  };

  const save = async () => {
    if (!amount || amount <= 0) return setError(t("money.tx.needAmount"));
    if (!accountId) return setError(t("money.tx.needAccount"));
    if (type === "transfer" && !toAccountId) return setError(t("money.tx.needToAccount"));
    setBusy(true);
    setError(null);
    const body = {
      type,
      date,
      amountSen: amount,
      accountId: Number(accountId),
      toAccountId: type === "transfer" ? Number(toAccountId) : null,
      toAmountSen: crossCurrency ? toAmount : null,
      categoryKey: type === "transfer" ? null : categoryKey || null,
      note: note.trim() || null,
      groupId: groupId === "" ? null : Number(groupId),
    };
    try {
      if (item) await api.updateTransaction(item.id, body);
      else await api.addTransaction(body);
      toast.success(t(item ? "money.tx.saved" : "money.tx.added"));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!item) return;
    if (!(await confirm({ title: t("money.tx.deleteTitle"), body: t("money.tx.deleteBody"), confirmLabel: t("money.delete"), danger: true }))) return;
    try {
      await api.deleteTransaction(item.id);
      toast.success(t("money.tx.deleted"));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  const tabs: { id: TxType; tone: string }[] = [
    { id: "expense", tone: "bg-rose-500" },
    { id: "income", tone: "bg-emerald-500" },
    { id: "transfer", tone: "bg-sky-500" },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(item ? "money.tx.editTitle" : "money.tx.addTitle")}
      footer={
        <>
          {item && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              {t("money.delete")}
            </Button>
          )}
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
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-stone-100 p-1" role="tablist" aria-label={t("money.tx.type")}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={type === tab.id}
              onClick={() => switchType(tab.id)}
              className={`rounded-xl px-3 py-2 text-sm font-bold transition ${type === tab.id ? `${tab.tone} text-white shadow-sm` : "text-ink-soft hover:text-ink"}`}
            >
              {t(`money.type.${tab.id}`)}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("money.tx.amount")}>
            <MoneyInput prefix={prefix(from)} valueSen={amount} onChangeSen={setAmount} aria-label={t("money.tx.amount")} autoFocus />
          </Field>
          <Field label={t("money.tx.date")} htmlFor="tx-date">
            <DateInput id="tx-date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t(type === "transfer" ? "money.tx.fromAccount" : type === "income" ? "money.tx.intoAccount" : "money.tx.paidFrom")} htmlFor="tx-acc">
            <select id="tx-acc" className="input-base" value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : "")}>
              {live.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {type === "transfer" ? (
            <Field label={t("money.tx.toAccount")} htmlFor="tx-to">
              <select id="tx-to" className="input-base" value={toAccountId} onChange={(e) => setToAccountId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">{t("money.tx.choose")}</option>
                {live.filter((a) => a.id !== accountId).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={t("money.tx.category")} htmlFor="tx-cat">
              <select id="tx-cat" className="input-base" value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)}>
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

        {crossCurrency && (
          <Field label={t("money.tx.arrives", { currency: to?.currency })} hint={t("money.tx.arrivesHint")}>
            <MoneyInput prefix={prefix(to)} valueSen={toAmount} onChangeSen={setToAmount} aria-label={t("money.tx.arrives", { currency: to?.currency })} />
          </Field>
        )}

        <Field label={t("money.tx.note")} htmlFor="tx-note">
          <input id="tx-note" className="input-base" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("money.tx.notePlaceholder")} />
        </Field>

        {groups.length > 0 && type !== "transfer" && (
          <Field label={t("money.tx.group")} htmlFor="tx-group">
            <select id="tx-group" className="input-base" value={groupId} onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">{t("money.tx.noGroup")}</option>
              {groups.filter((g) => !g.archived || g.id === item?.groupId).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {error && (
          <p className="text-sm font-semibold text-rose-600" role="alert">
            {error}
          </p>
        )}
      </div>
      {dialog}
    </Modal>
  );
}
