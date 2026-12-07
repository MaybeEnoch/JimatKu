import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Account } from "../api/client";
import AccountModal from "./AccountModal";

const ADD = "add";

/** Account picker whose last choice creates a new account, then selects it. */
export default function AccountSelect({
  id,
  accounts,
  exclude,
  value,
  currencies,
  onChange,
  onAccountsChanged,
}: {
  id: string;
  accounts: Account[];
  /** Hide this account, e.g. the other side of a transfer. */
  exclude?: number | "";
  value: number | "";
  currencies: string[];
  onChange: (id: number | "") => void;
  onAccountsChanged: () => void;
}) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  // Shown until the refreshed list arrives with it.
  const [created, setCreated] = useState<Account | null>(null);
  const options = (created && !accounts.some((a) => a.id === created.id) ? [...accounts, created] : accounts).filter((a) => a.id !== exclude);

  return (
    <>
      <select id={id} className="input-base" value={value} onChange={(e) => (e.target.value === ADD ? setAdding(true) : onChange(e.target.value ? Number(e.target.value) : ""))}>
        {/* Without this, "Add new account" would already be selected when there are no accounts, and picking it would do nothing. */}
        {value === "" && <option value="">{t("money.tx.choose")}</option>}
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
        <option value={ADD}>+ {t("money.account.addNew")}</option>
      </select>
      {adding && (
        <AccountModal
          open
          account={null}
          currencies={currencies}
          onClose={() => setAdding(false)}
          onSaved={(account) => {
            if (account) {
              setCreated(account);
              onChange(account.id);
            }
            onAccountsChanged();
          }}
        />
      )}
    </>
  );
}
