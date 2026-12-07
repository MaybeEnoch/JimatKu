import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../../api/client";
import { Button, EmptyState, ErrorBanner, Field, Modal, SkeletonList, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { AddButton, errorText, Row, RowList } from "./shared";

/** Other currencies and what one unit is worth in your base currency (MYR). Accounts in these convert at these rates. */
export default function CurrenciesSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const data = useLoad(() => api.currencies(), []);
  const [editing, setEditing] = useState<{ code: string; rate: string; n: number } | null>(null);
  const list = data.data?.currencies ?? [];

  const remove = async (code: string) => {
    try {
      await api.deleteCurrency(code);
      toast.success(t("currencies.deleted"));
      data.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError && e.code === "currency_in_use" ? t("currencies.inUse") : errorText(e));
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("currencies.hint", { base: data.data?.baseCurrency ?? "MYR" })}</p>
      {data.error && <ErrorBanner message={data.error} onRetry={data.refresh} />}
      {data.loading && !data.data && <SkeletonList rows={2} />}
      {data.data && list.length === 0 && <EmptyState title={t("currencies.emptyTitle", { base: data.data?.baseCurrency })} body={t("currencies.emptyBody")} />}
      {list.length > 0 && (
        <RowList>
          {list.map((c) => (
            <Row
              key={c.code}
              onClick={() => setEditing({ code: c.code, rate: String(c.rateToBase), n: Date.now() })}
              title={c.code}
              sub={t("currencies.rate", { code: c.code, rate: c.rateToBase, base: data.data?.baseCurrency })}
              trailing={
                <span
                  role="button"
                  tabIndex={0}
                  className="rounded-lg px-2 py-1 text-xs font-bold text-ink-faint hover:bg-rose-50 hover:text-rose-600"
                  onClick={(e) => (e.stopPropagation(), remove(c.code))}
                  onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), remove(c.code))}
                >
                  {t("money.delete")}
                </span>
              }
            />
          ))}
        </RowList>
      )}
      <AddButton label={t("currencies.add")} onClick={() => setEditing({ code: "", rate: "", n: Date.now() })} />
      {editing && <CurrencyModal key={editing.n} initial={editing} base={data.data?.baseCurrency ?? "MYR"} onClose={() => setEditing(null)} onSaved={data.refresh} />}
    </div>
  );
}

function CurrencyModal({ initial, base, onClose, onSaved }: { initial: { code: string; rate: string }; base: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState(initial.code);
  const [rate, setRate] = useState(initial.rate);
  const [error, setError] = useState<string | null>(null);
  const editing = initial.code !== "";

  const save = async () => {
    const value = Number(rate);
    if (!/^[A-Za-z]{3}$/.test(code.trim())) return setError(t("currencies.needCode"));
    if (!Number.isFinite(value) || value <= 0) return setError(t("currencies.needRate"));
    try {
      await api.setCurrency(code.trim().toUpperCase(), value);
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
      title={t(editing ? "currencies.edit" : "currencies.add")}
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
        <Field label={t("currencies.code")} htmlFor="cur-code" hint={t("currencies.codeHint")}>
          <input id="cur-code" className="input-base uppercase" value={code} maxLength={3} disabled={editing} onChange={(e) => setCode(e.target.value)} placeholder="USD" autoFocus={!editing} />
        </Field>
        <Field label={t("currencies.rateLabel", { code: code.toUpperCase() || "…", base })} htmlFor="cur-rate">
          <input id="cur-rate" className="input-base tabular-nums" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="4.45" autoFocus={editing} />
        </Field>
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
