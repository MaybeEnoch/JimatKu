import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Account, type Category, type ImportPreviewRow } from "../api/client";
import { formatRM } from "../lib/format";
import { categoryLabel } from "../lib/ledger";
import AccountSelect from "./AccountSelect";
import { Button, Field } from "./ui";

type AmountSign = "positive_expenses" | "negative_expenses";

/** Bring in a bank or e-wallet CSV: map the columns once, check the rows, and they become expenses on one account. */
export default function CsvImport({ accounts, categories, currencies, onAccountsChanged, onImported }: { accounts: Account[]; categories: Category[]; currencies: string[]; onAccountsChanged: () => void; onImported: () => void }) {
  const { t } = useTranslation();
  const live = accounts.filter((a) => !a.archived);
  const [accountId, setAccountId] = useState<number | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [map, setMap] = useState({ dateColumn: "", descriptionColumn: "", amountColumn: "", amountSign: "positive_expenses" as AmountSign });
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const account = accountId === "" ? (live[0]?.id ?? "") : accountId;

  const pickFile = async (f: File) => {
    const text = await f.text();
    setFile(f);
    setCsvText(text);
    setError(null);
    setPreview(null);
    setDone(null);
    const cols = (text.split(/\r?\n/)[0] ?? "").split(",").map((c) => c.replace(/"/g, "").trim());
    setHeaders(cols);
    const guess = (re: RegExp) => cols.find((c) => re.test(c.toLowerCase())) ?? "";
    setMap({ dateColumn: guess(/date|tarikh/), descriptionColumn: guess(/desc|detail|particular|merchant|keterangan/), amountColumn: guess(/amount|amt|jumlah|debit/), amountSign: "positive_expenses" });
  };

  const analyse = async () => {
    if (!file) return;
    setBusy(true);
    try {
      setPreview((await api.importCsvPreview({ fileName: file.name, csv: csvText, map })).preview);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const ready = preview?.filter((r) => r.valid && !r.duplicate) ?? [];
  const confirmImport = async () => {
    if (!file || ready.length === 0 || !account) return;
    setBusy(true);
    try {
      const res = await api.importCsvConfirm({ fileName: file.name, accountId: Number(account), rows: ready.map((r) => ({ date: r.date!, description: r.description, amountSen: r.amountSen!, category: r.category })) });
      setDone(res.imported);
      onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done != null) {
    return (
      <div className="card space-y-3 p-5">
        <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{t("import.done", { count: done })}</p>
        <a href="#/home" className="text-sm font-bold text-brand-700 hover:underline">
          {t("import.seeHome")}
        </a>
      </div>
    );
  }

  return (
    <div className="card space-y-4 p-5">
      <p className="text-sm text-ink-soft">{t("import.hint")}</p>
      <Field label={t("import.account")} htmlFor="imp-acc" hint={t("import.accountHint")}>
        <AccountSelect id="imp-acc" accounts={live} value={account} currencies={currencies} onChange={setAccountId} onAccountsChanged={onAccountsChanged} />
      </Field>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label={t("import.file")}
        className="block w-full text-sm text-ink-soft file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-bold file:text-brand-700"
        onChange={(e) => e.target.files?.[0] && pickFile(e.target.files[0])}
      />
      {file && headers.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(["dateColumn", "descriptionColumn", "amountColumn"] as const).map((k) => (
            <label key={k} className="block">
              <span className="label-base">{t(`import.${k === "dateColumn" ? "date" : k === "descriptionColumn" ? "description" : "amount"}`)}</span>
              <select className="input-base" value={map[k]} onChange={(e) => setMap((m) => ({ ...m, [k]: e.target.value }))}>
                <option value="">—</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {file && (
        <Field label={t("import.amountSign")} htmlFor="imp-sign">
          <select
            id="imp-sign"
            className="input-base"
            value={map.amountSign}
            onChange={(e) => {
              setMap((m) => ({ ...m, amountSign: e.target.value as AmountSign }));
              setPreview(null);
            }}
          >
            <option value="positive_expenses">{t("import.positiveExpenses")}</option>
            <option value="negative_expenses">{t("import.negativeExpenses")}</option>
          </select>
        </Field>
      )}
      {file && (
        <Button size="sm" disabled={!map.dateColumn || !map.descriptionColumn || !map.amountColumn || busy} onClick={analyse}>
          {t("import.analyse")}
        </Button>
      )}
      {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
      {preview && (
        <>
          <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto text-xs">
            {preview.map((r) => (
              <li key={r.row} className={`flex items-center gap-2 py-1.5 ${!r.valid ? "opacity-50" : ""}`}>
                <span className="w-20 shrink-0 tabular-nums text-ink-faint">{r.date ?? r.rawDate}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{r.description}</span>
                <span className="w-20 shrink-0 text-right tabular-nums text-ink">{r.amountSen != null ? formatRM(r.amountSen) : "?"}</span>
                <span className="chip hidden shrink-0 bg-stone-100 text-ink-soft sm:inline-flex">{categoryLabel(t, r.category, categories)}</span>
                {r.duplicate && <span className="chip shrink-0 bg-amber-100 text-amber-700">{t("import.duplicate")}</span>}
                {!r.valid && <span className="chip shrink-0 bg-rose-100 text-rose-600">{t("import.skipped")}</span>}
              </li>
            ))}
          </ul>
          <Button className="w-full" disabled={busy || ready.length === 0 || !account} onClick={confirmImport}>
            {t("import.confirm", { count: ready.length })}
          </Button>
        </>
      )}
    </div>
  );
}
