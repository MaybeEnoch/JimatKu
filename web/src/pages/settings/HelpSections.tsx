import { useTranslation } from "react-i18next";
import { ChevronRightIcon } from "../../components/Icons";

const TUTORIALS: { id: string; href: string }[] = [
  { id: "scan", href: "#/snap" },
  { id: "log", href: "#/home" },
  { id: "accounts", href: "#/accounts" },
  { id: "goals", href: "#/accounts/goals" },
  { id: "review", href: "#/dashboard" },
  { id: "recurring", href: "#/settings/recurring" },
  { id: "tax", href: "#/journey" },
  { id: "theme", href: "#/settings" },
];

/** Short how-tos, each with a button that opens the screen it talks about. */
export function TutorialsSection() {
  const { t } = useTranslation();
  return (
    <ol className="space-y-3">
      {TUTORIALS.map(({ id, href }, i) => (
        <li key={id} className="card p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-extrabold text-brand-700">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-extrabold text-ink">{t(`tutorials.${id}.title`)}</h3>
              <p className="mt-1 text-sm text-ink-soft">{t(`tutorials.${id}.body`)}</p>
              <a href={href} className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-brand-700 hover:underline">
                {t("tutorials.open")}
                <ChevronRightIcon className="h-4 w-4" />
              </a>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

const RELEASES = ["v2", "v1_2", "v1_1"] as const;

/** What changed, newest first. */
export function WhatsNewSection() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      {RELEASES.map((r, i) => (
        <article key={r} className="card p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-extrabold text-ink">{t(`whatsNew.${r}.title`)}</h3>
            {i === 0 && <span className="chip bg-brand-100 text-brand-700">{t("whatsNew.latest")}</span>}
          </div>
          <p className="text-xs text-ink-faint">{t(`whatsNew.${r}.date`)}</p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
            {(t(`whatsNew.${r}.items`, { returnObjects: true }) as string[]).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
