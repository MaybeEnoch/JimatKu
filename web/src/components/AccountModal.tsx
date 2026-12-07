import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type Account, type AccountType } from "../api/client";
import { ACCOUNT_TYPES } from "../lib/ledger";
import { Button, Field, Modal, MoneyInput, useConfirm, useToast } from "./ui";

/** Create or edit an account. Debt accounts take a positive "amount owed" and store it negative. */
export default function AccountModal({
  open,
  account,
  currencies,
  onClose,
  onSaved,
}: {
  open: boolean;
  account: Account | null;
  currencies: string[];
  onClose: () => void;
  /** Gets the new account when one was created. */
  onSaved: (created?: Account) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "bank");
  const [cardKind, setCardKind] = useState<"credit" | "debit">(account?.cardKind ?? "debit");
  const [currency, setCurrency] = useState(account?.currency ?? currencies[0] ?? "MYR");
  const [limit, setLimit] = useState<number | null>(account?.creditLimitSen ?? null);
  const [note, setNote] = useState(account?.note ?? "");
  const isDebt = type === "outstanding" || (type === "card" && cardKind === "credit");
  // The form shows what is owed as a positive number; the server stores it negative.
  const [opening, setOpening] = useState<number | null>(account ? Math.abs(account.openingSen) : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) return setError(t("money.account.needName"));
    setBusy(true);
    setError(null);
    const openingSen = (opening ?? 0) * (isDebt ? -1 : 1);
    try {
      const body = { name: name.trim(), type, cardKind: type === "card" ? cardKind : null, currency, openingSen, creditLimitSen: type === "card" && cardKind === "credit" ? limit : null, note: note.trim() || null };
      let created: Account | undefined;
      if (account) await api.updateAccount(account.id, body);
      else created = await api.createAccount({ ...body, cardKind: body.cardKind ?? undefined });
      toast.success(t(account ? "money.account.saved" : "money.account.added"));
      onSaved(created);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!account) return;
    const ok = await confirm({ title: t("money.account.deleteTitle"), body: t("money.account.deleteBody", { name: account.name }), confirmLabel: t("money.delete"), danger: true });
    if (!ok) return;
    try {
      await api.deleteAccount(account.id);
      toast.success(t("money.account.deleted"));
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "account_in_use") {
        const archive = await confirm({ title: t("money.account.inUseTitle"), body: t("money.account.inUseBody"), confirmLabel: t("money.account.archive") });
        if (archive) {
          await api.updateAccount(account.id, { archived: true });
          onSaved();
          onClose();
        }
      } else setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(account ? "money.account.editTitle" : "money.account.addTitle")}
      footer={
        <>
          {account && (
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
        <Field label={t("money.account.name")} htmlFor="acc-name">
          <input id="acc-name" className="input-base" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t("money.account.namePlaceholder")} autoFocus />
        </Field>
        <Field label={t("money.account.type")}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("money.account.type")}>
            {ACCOUNT_TYPES.map(({ type: ty, Icon, tone }) => (
              <button
                key={ty}
                type="button"
                role="radio"
                aria-checked={type === ty}
                onClick={() => setType(ty)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${type === ty ? "border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-100" : "border-stone-200 text-ink-soft hover:border-brand-300"}`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
                {t(`money.accountType.${ty}`)}
              </button>
            ))}
          </div>
        </Field>
        {type === "card" && (
          <Field label={t("money.account.cardKind")}>
            <div className="inline-flex rounded-xl border border-stone-200 p-1" role="radiogroup">
              {(["debit", "credit"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={cardKind === k} onClick={() => setCardKind(k)} className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${cardKind === k ? "bg-brand-600 text-white" : "text-ink-soft"}`}>
                  {t(`money.cardKind.${k}`)}
                </button>
              ))}
            </div>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("money.account.currency")} htmlFor="acc-cur">
            <select id="acc-cur" className="input-base" value={currency} disabled={!!account} onChange={(e) => setCurrency(e.target.value)}>
              {[...new Set([...currencies, currency])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={t(isDebt ? "money.account.owed" : "money.account.opening")} hint={t(isDebt ? "money.account.owedHint" : "money.account.openingHint")}>
            <MoneyInput prefix={currency === "MYR" ? "RM" : currency} valueSen={opening} onChangeSen={setOpening} aria-label={t("money.account.opening")} />
          </Field>
        </div>
        {type === "card" && cardKind === "credit" && (
          <Field label={t("money.account.limit")}>
            <MoneyInput prefix={currency === "MYR" ? "RM" : currency} valueSen={limit} onChangeSen={setLimit} aria-label={t("money.account.limit")} />
          </Field>
        )}
        <Field label={t("money.account.note")} htmlFor="acc-note">
          <input id="acc-note" className="input-base" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <p className="text-sm font-semibold text-rose-600" role="alert">{error}</p>}
      </div>
      {dialog}
    </Modal>
  );
}
