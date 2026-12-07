import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { BookIcon, CameraIcon, ClockIcon, PercentIcon, ShieldIcon, WalletIcon } from "../components/Icons";
import { Button, PageHeader } from "../components/ui";
import { useAppState } from "../lib/appState";
import { startTour } from "../lib/tour";

const FEATURES: { id: string; Icon: ComponentType<{ className?: string }> }[] = [
  { id: "snap", Icon: CameraIcon },
  { id: "claims", Icon: ShieldIcon },
  { id: "source", Icon: BookIcon },
  { id: "money", Icon: WalletIcon },
  { id: "deadlines", Icon: ClockIcon },
  { id: "tax", Icon: PercentIcon },
];

// The RM480 dental receipt from the demo.
const EXAMPLE = [
  { id: "company", amount: "RM300" },
  { id: "you", amount: "RM180" },
  { id: "relief", amount: "RM180" },
];

/** What JimatKu is and what it does. Opens with or without a profile. */
export default function AboutPage() {
  const { t } = useTranslation();
  const { gate, activeProfile } = useAppState();
  const inApp = gate === "ready";
  return (
    <div>
      <PageHeader back={inApp ? { href: "#/settings", label: t("nav.settings") } : { href: "#/", label: t("about.back") }} title={t("about.title")} />

      <section className="rounded-3xl bg-panel p-6 text-white sm:p-8">
        <h3 className="max-w-[22ch] text-balance text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{t("header.tagline")}</h3>
        <p className="mt-3 max-w-[60ch] leading-relaxed text-panel-soft">{t("about.intro")}</p>
        <div className="mt-6 border-t border-white/20 pt-5">
          <p className="text-sm font-semibold text-panel-soft">{t("about.example")}</p>
          <dl className="mt-3 grid gap-4 sm:grid-cols-3">
            {EXAMPLE.map(({ id, amount }) => (
              <div key={id}>
                <dt className="text-sm text-panel-soft">{t(`about.split.${id}`)}</dt>
                <dd className="text-2xl font-extrabold tabular-nums">{amount}</dd>
              </div>
            ))}
          </dl>
        </div>
        {inApp && activeProfile?.isDemo && (
          <Button variant="secondary" className="mt-6" onClick={startTour}>
            {t("tour.start")}
          </Button>
        )}
      </section>

      <section className="mt-8">
        <h3 className="text-xl font-extrabold tracking-tight text-ink">{t("about.featuresTitle")}</h3>
        <ul className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {FEATURES.map(({ id, Icon }) => (
            <li key={id} className="flex gap-3.5">
              <Icon className="mt-0.5 h-6 w-6 shrink-0 text-brand-700" />
              <div>
                <h4 className="font-bold text-ink">{t(`about.features.${id}.title`)}</h4>
                <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{t(`about.features.${id}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <p className="mt-8 border-t border-stone-200 pt-4 text-sm text-ink-soft">{t("about.disclaimer")}</p>
    </div>
  );
}
