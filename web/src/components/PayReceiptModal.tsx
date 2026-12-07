import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type Account, type FeedItem } from "../api/client";
import { formatMoney } from "../lib/format";
import AccountSelect from "./AccountSelect";
import { Button, Field, Modal, useToast } from "./ui";

/** A receipt in the feed has no account yet: choose where the money came from. */
export default function PayReceiptModal({
  item,
  accounts,
  currencies,
  onAccountsChanged,
  onClose,
  onSaved,
}: {
  item: FeedItem | null;
  accounts: Account[];
  currencies: string[];
  onAccountsChanged: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const live = accounts.filter((a) => !a.archived);
  const [accountId, setAccountId] = useState<number | "">(live[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!item?.receiptId || !accountId) return;
    setBusy(true);
    try {
      await api.payReceipt(item.receiptId, Number(accountId));
      toast.success(t("money.pay.done"));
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
      open={item !== null}
      onClose={onClose}
      title={t("money.pay.title")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("money.cancel")}
          </Button>
          <Button busy={busy} onClick={save} disabled={!accountId}>
            {t("money.pay.confirm")}
          </Button>
        </>
      }
    >
      {item && (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">{t("money.pay.body", { merchant: item.note || t("money.pay.thisReceipt"), amount: formatMoney(item.amountSen) })}</p>
          <Field label={t("money.tx.paidFrom")} htmlFor="pay-acc">
            <AccountSelect id="pay-acc" accounts={live} value={accountId} currencies={currencies} onChange={setAccountId} onAccountsChanged={onAccountsChanged} />
          </Field>
          {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
