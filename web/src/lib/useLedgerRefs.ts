import { api } from "../api/client";
import { useLoad } from "./appState";

/** Accounts, categories and groups: what every money form needs to fill its pickers. */
export function useLedgerRefs() {
  const accounts = useLoad(() => api.accounts(), []);
  const categories = useLoad(() => api.categories(), []);
  const groups = useLoad(() => api.groups(), []);
  const currencies = useLoad(() => api.currencies(), []);
  return {
    accounts: accounts.data?.accounts ?? [],
    summary: accounts.data?.summary ?? null,
    categories: categories.data?.categories ?? [],
    groups: groups.data?.groups ?? [],
    baseCurrency: currencies.data?.baseCurrency ?? "MYR",
    currencyCodes: [currencies.data?.baseCurrency ?? "MYR", ...(currencies.data?.currencies.map((c) => c.code) ?? [])],
    loading: accounts.loading || categories.loading,
    error: accounts.error ?? categories.error,
    refresh: () => {
      accounts.refresh();
      categories.refresh();
      groups.refresh();
      currencies.refresh();
    },
  };
}
