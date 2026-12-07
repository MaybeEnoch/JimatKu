import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/client";
import { DownloadIcon, UploadIcon } from "../../components/Icons";
import { Button, useToast } from "../../components/ui";
import { useAppState } from "../../lib/appState";
import { errorText } from "./shared";

/** Take your ledger out (JSON, CSV) or bring an earlier export back in. */
export default function DataSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const { reload } = useAppState();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (url: string, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url); // the profile cookie selects whose data this is
      if (!res.ok) throw new Error(`${res.status}`);
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallback;
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.importLedger(JSON.parse(await file.text()));
      setResult(t("data.imported", res));
      toast.success(t("data.importDone"));
      reload();
    } catch (e) {
      setError(e instanceof SyntaxError ? t("data.notJson") : errorText(e));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  };

  return (
    <div className="space-y-5">
      <section className="card space-y-3 p-5">
        <h3 className="text-sm font-extrabold text-ink">{t("data.exportTitle")}</h3>
        <p className="text-sm text-ink-soft">{t("data.exportHint")}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => download("/api/data/export", "jimatku-export.json")}>
            <DownloadIcon className="h-4 w-4" />
            {t("data.exportJson")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => download("/api/data/transactions.csv", "jimatku-transactions.csv")}>
            <DownloadIcon className="h-4 w-4" />
            {t("data.exportCsv")}
          </Button>
        </div>
      </section>
      <section className="card space-y-3 p-5">
        <h3 className="text-sm font-extrabold text-ink">{t("data.importTitle")}</h3>
        <p className="text-sm text-ink-soft">{t("data.importHint")}</p>
        <input ref={picker} type="file" accept="application/json,.json" className="sr-only" id="ledger-import" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        <Button variant="secondary" disabled={busy} onClick={() => picker.current?.click()}>
          <UploadIcon className="h-4 w-4" />
          {t("data.chooseFile")}
        </Button>
        {result && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{result}</p>}
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </section>
      <p className="px-1 text-xs text-ink-faint">{t("data.note")}</p>
    </div>
  );
}
