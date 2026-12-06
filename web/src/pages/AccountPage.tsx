import type { ComponentType } from "react";
import { policyApi } from "../api/client";
import { BookIcon, BriefcaseIcon, ChevronRightIcon, ShieldIcon, UserIcon } from "../components/Icons";
import { SkeletonCard } from "../components/ui";
import { useAppState, useLoad } from "../lib/appState";
import { formatRM } from "../lib/format";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

/** Account tab: who you are, your family, and the two sets of rules JimatKu checks against. */
export default function AccountPage() {
  const { t } = useTranslation();
  const { profile } = useAppState();
  const company = useLoad(() => policyApi("company").active(), []);
  const insurance = useLoad(() => policyApi("insurance").active(), []);
  if (!profile) return <SkeletonCard />;

  const { user, members } = profile;
  const [firstName, ...rest] = user.name.split(" ");
  const initials = `${firstName.charAt(0)}${rest.join(" ").charAt(0)}`.toUpperCase();
  const planName = (insurance.data?.config as { planName?: string } | null | undefined)?.planName ?? null;

  return (
    <div className="space-y-5">
      {/* Profile card */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-500 p-5 text-white">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold backdrop-blur">{initials}</span>
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold tracking-tight">{user.name}</h2>
            <p className="text-sm text-white/80">
              {t(`account.employment.${user.employmentType}`) === `account.employment.${user.employmentType}` ? t("account.employee") : t(`account.employment.${user.employmentType}`)}
              {user.employerName ? ` · ${user.employerName}` : ""}
            </p>
          </div>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <InfoRow Icon={BriefcaseIcon} tone="bg-emerald-100 text-emerald-700" label={t("account.employer")} value={user.employerName ?? t("account.notSet")} />
          <InfoRow Icon={ShieldIcon} tone="bg-sky-100 text-sky-700" label={t("account.insurancePlan")} value={planName ?? t("account.notSet")} />
          <InfoRow
            Icon={UserIcon}
            tone="bg-violet-100 text-violet-700"
            label={t("account.chargeableIncome")}
            value={t("account.perYear", { amount: formatRM(user.estAnnualChargeableIncomeSen) })}
          />
          <InfoRow
            Icon={UserIcon}
            tone="bg-violet-100 text-violet-700"
            label={t("account.taxBracket")}
            value={user.marginalTaxRatePercent != null ? `${user.marginalTaxRatePercent}%` : t("account.fromIncome")}
          />
        </div>
      </section>

      {/* Rules JimatKu checks against */}
      <section className="card p-5">
        <h3 className="text-xs font-bold uppercase tracking-widest text-ink-faint">{t("account.benefitRules")}</h3>
        <p className="mt-1 text-xs text-ink-faint">{t("account.benefitRulesHint")}</p>
        <ul className="mt-3 divide-y divide-stone-100">
          <LinkRow
            href="#/handbook"
            Icon={BookIcon}
            tone="bg-emerald-600 text-white"
            title={t("account.companyHandbook")}
            detail={company.data ? (company.data.summary ?? t("account.notSetUpYet")) : t("account.loading")}
            meta={company.data?.version ? `Version ${company.data.version}` : null}
          />
          <LinkRow
            href="#/insurance"
            Icon={ShieldIcon}
            tone="bg-sky-600 text-white"
            title={t("account.insurancePolicy")}
            detail={insurance.data ? (insurance.data.summary ?? t("account.notSetUpYet")) : t("account.loading")}
            meta={insurance.data?.version ? `Version ${insurance.data.version}` : null}
          />
        </ul>
      </section>

      {/* Family members */}
      <section className="card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
              <UserIcon className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-ink">{t("account.family")}</h3>
          </div>
          <a href="#/profile" className="text-sm font-semibold text-brand-700 hover:underline">
            {t("account.editProfile")}
          </a>
        </div>
        <p className="mt-1 text-xs text-ink-faint">{t("account.familyHint")}</p>
        <ul className="mt-4 divide-y divide-stone-100">
          {members.map((m) => {
            const isSelf = m.relationship === "self";
            return (
              <li key={m.id} className="flex items-center gap-3 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">{m.name.charAt(0)}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{m.name}</p>
                  <p className="text-xs text-ink-faint">
                    {isSelf ? t("account.youPrimary") : t(`account.relationship.${m.relationship}`)} · {t("account.years", { age: m.age })}
                    {m.isDisabled ? " · " + t("account.oku") : ""}
                    {m.isStudying ? " · " + t("account.studying") : ""}
                  </p>
                </div>
                {isSelf && <span className="chip bg-brand-50 text-brand-700">{t("account.primary")}</span>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function InfoRow({ Icon, tone, label, value }: { Icon: ComponentType<{ className?: string }>; tone: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{label}</p>
        <p className="truncate text-sm font-semibold text-ink">{value}</p>
      </div>
    </div>
  );
}

function LinkRow({
  href,
  Icon,
  tone,
  title,
  detail,
  meta,
}: {
  href: string;
  Icon: ComponentType<{ className?: string }>;
  tone: string;
  title: string;
  detail: string;
  meta: string | null;
}) {
  return (
    <li>
      <a href={href} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-brand-50/60">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">{title}</p>
          <p className="truncate text-xs text-ink-faint">{detail}</p>
        </div>
        {meta && <span className="chip hidden bg-stone-100 text-stone-600 sm:inline-flex">{meta}</span>}
        <ChevronRightIcon className="h-4 w-4 text-ink-faint" />
      </a>
    </li>
  );
}
