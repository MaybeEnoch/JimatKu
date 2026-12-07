/**
 * 报账 claim packs (proposal 6.5): pick receipts, build a pack, export it
 * (printable page / CSV), and track Draft → Submitted → Paid. Marking Paid
 * makes the company reimbursement block relief (rule R3).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { ClaimPack } from "../api/client";
import type { ReceiptListItem } from "../api/types";
import { Button, ErrorBanner, Pill, useToast } from "../components/ui";
import { InfoButton } from "../components/InfoButton";
import { formatRM } from "../lib/format";

type Screen = "list" | "build";

export default function ClaimPacks() {
  const { t } = useTranslation();
  const explainParas = [t("packs.explainP1"), t("packs.explainP2"), t("packs.explainP3")];
  const toast = useToast();
  const [screen, setScreen] = useState<Screen>("list");
  const [packs, setPacks] = useState<ClaimPack[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Set<number>>(new Set());

  const load = useCallback(() => {
    api.claimPacks().then((r) => setPacks(r.packs)).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const reload = useCallback(() => {
    load();
    setScreen("list");
  }, [load]);

  const toggle = (id: number) => {
    setPick((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (error) return <ErrorBanner message={error} onRetry={load} />;

  if (screen === "build") {
    return <Builder {...{ pick, toggle, onBack: () => setScreen("list"), onCreated: reload }} />;
  }

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-base font-extrabold text-ink">
          {t("packs.title")}
          <InfoButton paragraphs={explainParas} />
        </h3>
        <Button size="sm" onClick={() => setScreen("build")}>
          + {t("packs.new")}
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink-faint">{t("packs.hint")}</p>
      {!packs ? (
        <div className="mt-4 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
        </div>
      ) : packs.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">{t("packs.empty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-stone-100">
          {packs.map((p) => (
            <li key={p.id} className="py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{p.title}</p>
                  <p className="text-xs text-ink-faint">
                    {p.receiptsCount} {t("packs.receipts")} · {formatRM(p.totalSen)}
                    {p.fromDate ? ` · ${p.fromDate} → ${p.toDate}` : ""}
                  </p>
                </div>
                <PackStatusPill status={p.status} />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={`/api/claim-packs/${p.id}/export`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                >
                  🖨 {t("packs.print")}
                </a>
                <a
                  href={`/api/claim-packs/${p.id}/export?format=csv`}
                  className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                >
                  ⬇ CSV
                </a>
                {p.status === "draft" && (
                  <Button size="sm" variant="secondary" onClick={() => void move(p, "submitted")}>
                    {t("packs.submit")}
                  </Button>
                )}
                {p.status === "submitted" && (
                  <Button size="sm" onClick={() => void move(p, "paid")}>
                    {t("packs.markPaid")}
                  </Button>
                )}
                {p.status === "draft" && (
                  <Button size="sm" variant="ghost" onClick={() => void remove(p)}>
                    {t("actions.delete")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  async function move(p: ClaimPack, status: "submitted" | "paid") {
    if (status === "paid") {
      const ok = window.confirm(t("packs.paidConfirm"));
      if (!ok) return;
    }
    try {
      await api.updateClaimPack(p.id, status);
      toast.success(t(`packs.status.${status}`));
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function remove(p: ClaimPack) {
    try {
      await api.deleteClaimPack(p.id);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
}

function PackStatusPill({ status }: { status: ClaimPack["status"] }) {
  const { t } = useTranslation();
  if (status === "paid") return <Pill tone="success">{t("packs.status.paid")}</Pill>;
  if (status === "submitted") return <Pill tone="info">{t("packs.status.submitted")}</Pill>;
  return <Pill tone="neutral">{t("packs.status.draft")}</Pill>;
}

/** Builder: tick receipts (checked ones with a date), name the pack, create it. */
function Builder({ pick, toggle, onBack, onCreated }: { pick: Set<number>; toggle: (id: number) => void; onBack: () => void; onCreated: () => void }) {
  const { t } = useTranslation();
  const explainParas = [t("packs.explainP1"), t("packs.explainP2"), t("packs.explainP3")];
  const toast = useToast();
  const [receipts, setReceipts] = useState<ReceiptListItem[] | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [claimAmounts, setClaimAmounts] = useState<Record<number, number>>({});

  useEffect(() => {
    Promise.all([api.receipts({ status: "checked" }), api.claims(), api.claimPacks()])
      .then(([r, claims, packs]) => {
        const amounts: Record<number, number> = {};
        const packed = new Set(packs.packs.flatMap(p => p.receipts.map(r => r.id)));
        for (const c of claims) if (c.channel === "company" && c.status === "pending") amounts[c.receiptId] = (amounts[c.receiptId] ?? 0) + c.amountSen;
        setClaimAmounts(amounts);
        setReceipts(r.receipts.filter(x => x.date && x.fileUrl && amounts[x.id] > 0 && !packed.has(x.id)));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const picked = useMemo(() => (receipts ?? []).filter((r) => pick.has(r.id)), [receipts, pick]);
  const total = picked.reduce((s, r) => s + (claimAmounts[r.id] ?? 0), 0);

  const create = async () => {
    setCreating(true);
    try {
      await api.createClaimPack({ title: title.trim() || t("packs.defaultTitle"), receiptIds: picked.map(r => r.id) });
      toast.success(t("packs.created"));
      onCreated();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-base font-extrabold text-ink">
          {t("packs.buildTitle")}
          <InfoButton paragraphs={explainParas} />
        </h3>
        <Button size="sm" variant="ghost" onClick={onBack}>
          ← {t("journey.back")}
        </Button>
      </div>
      {error && <div className="mt-3"><ErrorBanner message={error} onRetry={onBack} /></div>}
      {!receipts ? (
        <div className="mt-4 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
        </div>
      ) : receipts.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">{t("packs.noReceipts")}</p>
      ) : (
        <>
          <input
            className="input-base mt-3"
            placeholder={t("packs.namePlaceholder")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <ul className="mt-3 max-h-72 divide-y divide-stone-100 overflow-y-auto">
            {receipts.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => toggle(r.id)}
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                >
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${pick.has(r.id) ? "border-brand-600 bg-brand-600 text-white" : "border-stone-300"}`}>
                    {pick.has(r.id) ? "✓" : ""}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{r.merchantName ?? t("packs.unnamed")}</span>
                    <span className="block text-[11px] text-ink-faint">{r.date}</span>
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatRM(claimAmounts[r.id] ?? 0)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between text-sm">
            <span className="text-ink-soft">
              {picked.length} {t("packs.receipts")}
            </span>
            <span className="font-extrabold text-ink">{formatRM(total)}</span>
          </div>
          <Button className="mt-3 w-full" disabled={picked.length === 0 || creating} onClick={create}>
            {t("packs.create")}
          </Button>
        </>
      )}
    </div>
  );
}
