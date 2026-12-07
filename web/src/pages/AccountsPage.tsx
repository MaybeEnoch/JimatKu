import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type Account, type Goal } from "../api/client";
import AccountModal from "../components/AccountModal";
import { PlusIcon, TargetIcon, TrashIcon } from "../components/Icons";
import { Button, EmptyState, ErrorBanner, Field, Modal, MoneyInput, Pill, ProgressBar, SkeletonList, useConfirm, useToast } from "../components/ui";
import { useLoad } from "../lib/appState";
import { formatDate, formatMoney, formatRM } from "../lib/format";
import { ACCOUNT_TYPES, accountKindLabel } from "../lib/ledger";
import type { AccountsTab } from "../lib/router";
import { useLedgerRefs } from "../lib/useLedgerRefs";
import DateInput from "../components/DateInput";

export default function AccountsPage({ tab }: { tab: AccountsTab }) {
  const { t } = useTranslation();
  const refs = useLedgerRefs();
  const goals = useLoad(() => api.goals(), []);
  const summary = refs.summary;

  return (
    <div className="space-y-5">
      <section className="card overflow-hidden" aria-label={t("accountsPage.netAssets")}>
        <div className="bg-gradient-to-br from-brand-600 to-brand-500 p-5 text-white">
          <p className="text-xs font-bold uppercase tracking-wide text-white/75">{t("accountsPage.netAssets")}</p>
          <p className="mt-1 text-3xl font-extrabold tabular-nums tracking-tight">{summary ? formatMoney(summary.netSen, summary.baseCurrency) : "—"}</p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-stone-100">
          <div className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-faint">{t("accountsPage.assets")}</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-600">{summary ? formatMoney(summary.assetsSen, summary.baseCurrency) : "—"}</p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-faint">{t("accountsPage.debts")}</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums text-rose-600">{summary ? formatMoney(summary.liabilitiesSen, summary.baseCurrency) : "—"}</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1" role="tablist" aria-label={t("accountsPage.tabs")}>
        {(["accounts", "goals"] as const).map((id) => (
          <a
            key={id}
            role="tab"
            aria-selected={tab === id}
            href={id === "accounts" ? "#/accounts" : "#/accounts/goals"}
            className={`rounded-xl px-4 py-2 text-center text-sm font-bold transition ${tab === id ? "bg-white text-brand-700 shadow-sm" : "text-ink-soft hover:text-ink"}`}
          >
            {t(`accountsPage.${id}`)}
          </a>
        ))}
      </div>

      {tab === "accounts" ? (
        <AccountsList accounts={refs.accounts} loading={refs.loading} error={refs.error} currencies={refs.currencyCodes} onChanged={() => (refs.refresh(), goals.refresh())} />
      ) : (
        <GoalsList goals={goals.data?.goals ?? []} loading={goals.loading && !goals.data} error={goals.error} accounts={refs.accounts} onChanged={() => (goals.refresh(), refs.refresh())} />
      )}
    </div>
  );
}

/* ---------- Accounts ---------- */

export function AccountsList({ accounts, loading, error, currencies, onChanged }: { accounts: Account[]; loading: boolean; error: string | null; currencies: string[]; onChanged: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<{ account: Account | null; n: number } | null>(null);
  const live = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const groups = ACCOUNT_TYPES.map((m) => ({ ...m, items: live.filter((a) => a.type === m.type) })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-5">
      {error && <ErrorBanner message={error} />}
      {loading && accounts.length === 0 && <SkeletonList rows={3} />}
      {groups.map(({ type, Icon, tone, items }) => {
        const subtotal = items.reduce((s, a) => s + a.baseBalanceSen, 0);
        return (
          <section key={type} aria-label={t(`money.accountType.${type}`)}>
            <div className="mb-1.5 flex items-baseline justify-between px-1">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">{t(`money.accountTypePlural.${type}`)}</h3>
              <span className={`text-xs font-bold tabular-nums ${subtotal < 0 ? "text-rose-600" : "text-ink-faint"}`}>{formatRM(subtotal)}</span>
            </div>
            <ul className="card divide-y divide-stone-100 overflow-hidden">
              {items.map((a) => (
                <li key={a.id}>
                  <button onClick={() => setEditing({ account: a, n: Date.now() })} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-brand-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink">{a.name}</span>
                      <span className="block truncate text-xs text-ink-faint">
                        {accountKindLabel(t, a)}
                        {a.availableCreditSen != null && ` · ${t("accountsPage.available", { amount: formatMoney(a.availableCreditSen, a.currency) })}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className={`block text-sm font-extrabold tabular-nums ${a.balanceSen < 0 ? "text-rose-600" : "text-ink"}`}>{formatMoney(a.balanceSen, a.currency)}</span>
                      {a.currency !== "MYR" && <span className="block text-[11px] text-ink-faint tabular-nums">≈ {formatRM(a.baseBalanceSen)}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!loading && live.length === 0 && <EmptyState title={t("accountsPage.emptyTitle")} body={t("accountsPage.emptyBody")} />}

      <Button className="w-full sm:w-auto" onClick={() => setEditing({ account: null, n: Date.now() })}>
        <PlusIcon className="h-4 w-4" />
        {t("money.account.addTitle")}
      </Button>

      {archived.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-bold text-ink-soft">{t("accountsPage.archived", { count: archived.length })}</summary>
          <ul className="mt-3 space-y-2">
            {archived.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-ink-soft">{a.name}</span>
                <Button size="sm" variant="secondary" onClick={() => api.updateAccount(a.id, { archived: false }).then(onChanged)}>
                  {t("accountsPage.restore")}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {editing && <AccountModal key={editing.n} open account={editing.account} currencies={currencies} onClose={() => setEditing(null)} onSaved={onChanged} />}
    </div>
  );
}

/* ---------- Goals ---------- */

function GoalsList({ goals, loading, error, accounts, onChanged }: { goals: Goal[]; loading: boolean; error: string | null; accounts: Account[]; onChanged: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [creating, setCreating] = useState<number | null>(null);
  const [contributing, setContributing] = useState<{ goal: Goal; sign: 1 | -1; n: number } | null>(null);

  const remove = async (g: Goal) => {
    if (!(await confirm({ title: t("goals.deleteTitle"), body: t("goals.deleteBody", { name: g.name }), confirmLabel: t("money.delete"), danger: true }))) return;
    await api.deleteGoal(g.id);
    toast.success(t("goals.deleted"));
    onChanged();
  };

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} />}
      {loading && <SkeletonList rows={2} />}
      {!loading && goals.length === 0 && <EmptyState title={t("goals.emptyTitle")} body={t("goals.emptyBody")} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {goals.map((g) => {
          const done = g.savedSen >= g.targetSen;
          return (
            <li key={g.id} className="card space-y-3 p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <TargetIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="truncate text-sm font-extrabold text-ink">{g.name}</h4>
                  <p className="truncate text-xs text-ink-faint">
                    {g.accountName ? t("goals.inAccount", { account: g.accountName }) : t("goals.noAccount")}
                    {g.targetDate ? ` · ${t("goals.by", { date: formatDate(g.targetDate) })}` : ""}
                  </p>
                </div>
                {done && <Pill tone="success">{t("goals.reached")}</Pill>}
                <button onClick={() => remove(g)} aria-label={t("money.delete")} className="rounded-lg p-1.5 text-ink-faint hover:bg-rose-50 hover:text-rose-600">
                  <TrashIcon className="h-4 w-4" />
                </button>
              </div>
              <div>
                <div className="mb-1 flex items-baseline justify-between text-sm">
                  <span className="font-extrabold tabular-nums text-ink">{formatRM(g.savedSen)}</span>
                  <span className="text-xs text-ink-faint tabular-nums">{t("goals.of", { target: formatRM(g.targetSen) })}</span>
                </div>
                <ProgressBar value={Math.min(100, g.progressPercent)} className={done ? "bg-emerald-500" : "bg-brand-500"} height="h-2" />
                <p className="mt-1 text-right text-[11px] font-semibold text-ink-faint">{g.progressPercent}%</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" onClick={() => setContributing({ goal: g, sign: 1, n: Date.now() })}>
                  {t("goals.putAway")}
                </Button>
                <Button size="sm" variant="secondary" disabled={g.savedSen === 0} onClick={() => setContributing({ goal: g, sign: -1, n: Date.now() })}>
                  {t("goals.takeBack")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Button className="w-full sm:w-auto" onClick={() => setCreating(Date.now())}>
        <PlusIcon className="h-4 w-4" />
        {t("goals.add")}
      </Button>
      {creating !== null && <GoalModal key={creating} accounts={accounts} onClose={() => setCreating(null)} onSaved={onChanged} />}
      {contributing && <ContributeModal key={contributing.n} goal={contributing.goal} sign={contributing.sign} onClose={() => setContributing(null)} onSaved={onChanged} />}
      {dialog}
    </div>
  );
}

function GoalModal({ accounts, onClose, onSaved }: { accounts: Account[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const holders = accounts.filter((a) => !a.archived && !a.isLiability);
  const [name, setName] = useState("");
  const [target, setTarget] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [accountId, setAccountId] = useState<number | "">(holders.find((a) => a.type === "savings")?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) return setError(t("goals.needName"));
    if (!target || target <= 0) return setError(t("goals.needTarget"));
    setBusy(true);
    try {
      await api.createGoal({ name: name.trim(), targetSen: target, targetDate: date || undefined, accountId: accountId === "" ? null : Number(accountId) });
      toast.success(t("goals.created"));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("goals.add")}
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
        <Field label={t("goals.name")} htmlFor="goal-name">
          <input id="goal-name" className="input-base" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t("goals.namePlaceholder")} autoFocus />
        </Field>
        <Field label={t("goals.target")}>
          <MoneyInput valueSen={target} onChangeSen={setTarget} aria-label={t("goals.target")} />
        </Field>
        <Field label={t("goals.targetDate")} htmlFor="goal-date">
          <DateInput id="goal-date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={t("goals.account")} hint={t("goals.accountHint")} htmlFor="goal-acc">
          <select id="goal-acc" className="input-base" value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">{t("goals.noAccount")}</option>
            {holders.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        {error && <p className="text-sm font-semibold text-rose-600" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

function ContributeModal({ goal, sign, onClose, onSaved }: { goal: Goal; sign: 1 | -1; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!amount || amount <= 0) return setError(t("money.tx.needAmount"));
    setBusy(true);
    try {
      await api.contributeGoal(goal.id, amount * sign);
      toast.success(t(sign === 1 ? "goals.putAwayDone" : "goals.tookBackDone"));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === "not_enough_in_account" ? t("goals.notEnough") : e.code === "below_zero" ? t("goals.belowZero") : e.message) : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t(sign === 1 ? "goals.putAwayTitle" : "goals.takeBackTitle", { name: goal.name })}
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
        <Field label={t("money.tx.amount")}>
          <MoneyInput valueSen={amount} onChangeSen={setAmount} aria-label={t("money.tx.amount")} autoFocus />
        </Field>
        {goal.accountName && <p className="text-xs text-ink-faint">{t("goals.stays", { account: goal.accountName })}</p>}
        {error && <p className="text-sm font-semibold text-rose-600" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

