/**
 * "Pay or refund?" estimate (v3 Step 6 "Do"): income → reliefs → chargeable → bands →
 * rebate → PCB/zakat → refund or balance. All numbers come from code on the server
 * (/api/tax/cheatsheet, /api/tax/estimate); the band chart is hand-built bars,
 * no chart library, per the stack rules.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { CheatsheetResponse, TaxEstimateInput, TaxEstimateResponse } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { formatRM } from "../lib/format";

export default function PayOrRefund({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation();
  const [data, setData] = useState<CheatsheetResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.cheatsheet()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }
  if (error) return <ErrorBanner message={error} onRetry={() => setError(null)} />;
  if (!data) return null;

  const e = data.estimate;
  const hasEa = data.hasEa;

  // The same inputs the cheatsheet used, for the "what changed" recompute.
  const baseInputs: TaxEstimateInput = {
    employmentIncomeSen: incomeSen(data),
    epfSen: itemSen(data, "epf_employee"),
    socsoEisSen: itemSen(data, "socso") + itemSen(data, "eis"),
    lifeInsuranceSen: 0,
    receiptReliefSen: itemSen(data, "receipt_relief"),
    pcbPaidSen: itemSen(data, "pcb_paid"),
    zakatPaidSen: itemSen(data, "zakat_paid"),
  };

  return (
    <div className="space-y-4">
      <div className={`card p-5 ${data.outcome === "refund" ? "border-emerald-200" : data.outcome === "pay" ? "border-amber-200" : ""}`}>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-ink">{t("estimate.title")}</h3>
          {hasEa && <Pill tone="info">{data.employerName ?? ""}</Pill>}
        </div>

        {!hasEa ? (
          <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-700">{t("estimate.needEa")}</p>
        ) : (
          <>
            <p
              className={`mt-3 text-2xl font-extrabold ${
                data.outcome === "refund" ? "text-emerald-600" : data.outcome === "pay" ? "text-amber-600" : "text-ink"
              }`}
            >
              {data.outcome === "refund"
                ? t("estimate.refundTitle", { amount: formatRM(data.amountSen) })
                : data.outcome === "pay"
                  ? t("estimate.payTitle", { amount: formatRM(data.amountSen) })
                  : t("estimate.balancedTitle")}
            </p>
            <p className="mt-1 text-xs text-ink-faint">{t("journey.estimateOnly")}</p>
            {data.safeEstimate && data.safeEstimate.unprovenReliefSen > 0 && (
              <div className="mt-3 space-y-1.5 rounded-xl bg-stone-50 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-ink-soft">{t("estimate.provenOnly")}</span>
                  <span className="font-extrabold text-emerald-600 tabular-nums">{formatRM(data.safeEstimate.amountSen)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-soft">{t("estimate.withUnproven")}</span>
                  <span className="font-bold text-ink tabular-nums">{formatRM(data.safeEstimate.fullAmountSen)}</span>
                </div>
                <p className="text-[11px] text-ink-faint">
                  {t("estimate.unprovenNote", { amount: formatRM(data.safeEstimate.unprovenReliefSen) })}
                </p>
              </div>
            )}
          </>
        )}

        <div className="mt-4 space-y-1.5 text-sm">
          <Row label={t("estimate.income")} value={formatRM(incomeSen(data))} />
          <Row label={t("estimate.reliefs")} value={"− " + formatRM(e.reliefsSen)} />
          <Row label={t("estimate.chargeable")} value={formatRM(e.chargeableIncomeSen)} strong />
          <Row label={t("estimate.taxByBand")} value={formatRM(e.taxBeforeRebateSen)} />
          {e.rebateSen > 0 && <Row label={t("estimate.rebate")} value={"− " + formatRM(e.rebateSen)} />}
          {e.zakatCreditSen > 0 && <Row label={t("estimate.zakatCredit")} value={"− " + formatRM(e.zakatCreditSen)} />}
          {e.pcbPaidSen > 0 && <Row label={t("estimate.pcbPaid")} value={"− " + formatRM(e.pcbPaidSen)} />}
        </div>
      </div>

      {hasEa && <BandChart chargeableSen={e.chargeableIncomeSen} bands={e.bands} />}

      {hasEa && (
        <WhatChanged
          baseInputs={baseInputs}
          marginalRatePercent={e.marginalRatePercent}
          receiptReliefSen={itemSen(data, "receipt_relief")}
        />
      )}
    </div>
  );
}

function itemSen(data: CheatsheetResponse, id: string): number {
  return data.items.find((i) => i.id === id)?.valueSen ?? 0;
}

function incomeSen(data: CheatsheetResponse): number {
  return itemSen(data, "employment_income");
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-ink-soft">{label}</span>
      <span className={strong ? "font-extrabold text-ink" : "font-semibold text-ink"}>{value}</span>
    </div>
  );
}

/** The band table with the user's band highlighted (proposal 6.2). */
function BandChart({ chargeableSen, bands }: { chargeableSen: number; bands: TaxEstimateResponse["result"]["bands"] }) {
  const { t } = useTranslation();
  const usedBands = bands.filter((b) => b.taxableSen > 0);
  const maxTax = Math.max(...usedBands.map((b) => b.taxSen), 1);
  // The user's band: the last band they pay tax in (or the first when no tax).
  const activeBand = [...bands]
    .reverse()
    .find((b) => b.taxSen > 0) ?? bands[0];

  return (
    <div className="card p-5">
      <h3 className="text-base font-extrabold text-ink">{t("estimate.bandTable")}</h3>
      <p className="mt-1 text-xs text-ink-faint">{t("estimate.marginal", { rate: activeBand?.ratePercent ?? 0 })}</p>
      <div className="mt-3 space-y-2">
        {usedBands.map((b, i) => {
          const on = activeBand != null && b.fromSen === activeBand.fromSen;
          return (
            <div key={i} className={`rounded-xl p-2.5 ${on ? "bg-brand-50 ring-1 ring-brand-300" : "bg-stone-50"}`}>
              <div className="flex justify-between text-xs font-semibold">
                <span className={on ? "text-brand-800" : "text-ink-soft"}>
                  {formatRM(b.fromSen)} – {b.toSen == null ? "∞" : formatRM(b.toSen)}
                  {on ? ` · ${t("estimate.yourBand")}` : ""}
                </span>
                <span className={on ? "text-brand-700" : "text-ink-faint"}>
                  {b.ratePercent}% · {formatRM(b.taxSen)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-200">
                <div className={`h-full rounded-full ${on ? "bg-brand-600" : "bg-stone-400"}`} style={{ width: `${(b.taxSen / maxTax) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {chargeableSen === 0 && (
        <p className="mt-2 text-xs text-ink-faint">{t("estimate.noData")}</p>
      )}
    </div>
  );
}

/** "What changed when a relief is added" — the RM150 → RM9 teaching moment.
 * The server recomputes with +RM150 receipt relief, so every number comes from
 * code running the config band table, never from this component. */
function WhatChanged({ baseInputs, marginalRatePercent, receiptReliefSen: current }: {
  baseInputs: TaxEstimateInput;
  marginalRatePercent: number;
  receiptReliefSen: number;
}) {
  const { t } = useTranslation();
  const [withRelief, setWithRelief] = useState<TaxEstimateResponse["result"] | null>(null);
  const exampleRelief = 15_000;
  // Teaching number: relief × marginal rate, the same formula the engine uses.
  const savedSen = Math.round((exampleRelief * marginalRatePercent) / 100);

  const open = async () => {
    try {
      const res = await api.taxEstimate({ ...baseInputs, receiptReliefSen: (baseInputs.receiptReliefSen ?? 0) + exampleRelief });
      setWithRelief(res.result);
    } catch {
      setWithRelief(null);
    }
  };

  return (
    <div className="card p-5">
      <h3 className="text-base font-extrabold text-ink">{t("estimate.whatChangedTitle")}</h3>
      <p className="mt-2 text-sm text-ink-soft">
        {t("estimate.whatChanged", { relief: formatRM(exampleRelief), saved: formatRM(savedSen) })}
      </p>
      {current > 0 && (
        <p className="mt-1 text-xs text-ink-faint">
          {t("cheatsheet.labels.receipt_relief")}: {formatRM(current)}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        className="mt-3"
        onClick={() => (withRelief ? setWithRelief(null) : void open())}
      >
        {withRelief ? "−" : "+"} {t("estimate.whatChangedExample")}
      </Button>
      {withRelief && (
        <div className="mt-3 space-y-1.5 rounded-xl bg-stone-50 p-3 text-sm">
          <Row label={t("estimate.chargeable")} value={formatRM(withRelief.chargeableIncomeSen)} />
          <Row label={t("estimate.taxByBand")} value={formatRM(withRelief.taxBeforeRebateSen)} />
          <Row label={t("estimate.result")} value={formatRM(Math.abs(withRelief.finalTaxSen))} strong />
        </div>
      )}
    </div>
  );
}
