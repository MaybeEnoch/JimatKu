import type { ComponentType } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { policyApi } from "../api/client";
import ClaimPacks from "../components/ClaimPacks";
import {
  BankIcon,
  BookIcon,
  BriefcaseIcon,
  CalendarIcon,
  ChevronRightIcon,
  CoinsIcon,
  DownloadIcon,
  FamilyIcon,
  FolderIcon,
  HelpIcon,
  MoonIcon,
  ReceiptIcon,
  RepeatIcon,
  ShieldIcon,
  SparkleIcon,
  SunIcon,
  TagIcon,
  UndoIcon,
  UploadIcon,
  UserIcon,
  WalletIcon,
} from "../components/Icons";
import { PageHeader, SkeletonCard } from "../components/ui";
import { useAppState, useLoad } from "../lib/appState";
import { formatDate, formatRM } from "../lib/format";
import type { SettingsSection } from "../lib/router";
import { useTheme } from "../lib/theme";
import ProfilePage from "./ProfilePage";
import { AccountsList } from "./AccountsPage";
import BudgetSection from "./settings/BudgetSection";
import CategoriesSection from "./settings/CategoriesSection";
import CurrenciesSection from "./settings/CurrenciesSection";
import DataSection from "./settings/DataSection";
import GroupsSection from "./settings/GroupsSection";
import { TutorialsSection, WhatsNewSection } from "./settings/HelpSections";
import InstalmentsSection from "./settings/InstalmentsSection";
import RecurringSection from "./settings/RecurringSection";
import CsvImport from "../components/CsvImport";
import { useLedgerRefs } from "../lib/useLedgerRefs";

type IconType = ComponentType<{ className?: string }>;

interface CardDef {
  id: SettingsSection | "receipts";
  href: string;
  Icon: IconType;
  tone: string;
}

const MANAGE: CardDef[] = [
  { id: "accounts", href: "#/settings/accounts", Icon: BankIcon, tone: "bg-emerald-100 text-emerald-700" },
  { id: "family", href: "#/settings/family", Icon: FamilyIcon, tone: "bg-violet-100 text-violet-700" },
  { id: "groups", href: "#/settings/groups", Icon: FolderIcon, tone: "bg-sky-100 text-sky-700" },
  { id: "receipts", href: "#/receipts", Icon: ReceiptIcon, tone: "bg-amber-100 text-amber-700" },
  { id: "budget", href: "#/settings/budget", Icon: WalletIcon, tone: "bg-rose-100 text-rose-700" },
  { id: "currencies", href: "#/settings/currencies", Icon: CoinsIcon, tone: "bg-amber-100 text-amber-700" },
  { id: "categories", href: "#/settings/categories", Icon: TagIcon, tone: "bg-violet-100 text-violet-700" },
  { id: "recurring", href: "#/settings/recurring", Icon: RepeatIcon, tone: "bg-sky-100 text-sky-700" },
  { id: "instalments", href: "#/settings/instalments", Icon: CalendarIcon, tone: "bg-emerald-100 text-emerald-700" },
  { id: "claim-back", href: "#/settings/claim-back", Icon: UndoIcon, tone: "bg-rose-100 text-rose-700" },
];
const DATA: CardDef[] = [
  { id: "statement-import", href: "#/settings/statement-import", Icon: UploadIcon, tone: "bg-sky-100 text-sky-700" },
  { id: "data", href: "#/settings/data", Icon: DownloadIcon, tone: "bg-emerald-100 text-emerald-700" },
];
const HELP: CardDef[] = [
  { id: "tutorials", href: "#/settings/tutorials", Icon: HelpIcon, tone: "bg-violet-100 text-violet-700" },
  { id: "whats-new", href: "#/settings/whats-new", Icon: SparkleIcon, tone: "bg-amber-100 text-amber-700" },
];

export default function SettingsPage({ section }: { section: SettingsSection | null }) {
  if (section) return <SettingsSectionPage section={section} />;
  return <SettingsHome />;
}

function SettingsHome() {
  const { t } = useTranslation();
  const { profile } = useAppState();
  const company = useLoad(() => policyApi("company").active(), []);
  const insurance = useLoad(() => policyApi("insurance").active(), []);
  const { theme, setTheme } = useTheme();
  if (!profile) return <SkeletonCard />;

  const { user } = profile;
  const [firstName, ...rest] = user.name.split(" ");
  const initials = `${firstName.charAt(0)}${rest.join(" ").charAt(0)}`.toUpperCase();
  const planName = (insurance.data?.config as { planName?: string } | null | undefined)?.planName ?? null;

  return (
    <div className="space-y-5">
      <section className="card overflow-hidden">
        <div className="flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-500 p-5 text-white">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold backdrop-blur">{initials}</span>
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold tracking-tight">{user.name}</h2>
            <p className="text-sm text-white/80">
              {t(`account.employment.${user.employmentType}`)}
              {user.employerName ? ` · ${user.employerName}` : ""}
            </p>
          </div>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <InfoRow Icon={CalendarIcon} tone="bg-amber-100 text-amber-700" label={t("settings.tracking")} value={trackingText(user.createdAt, t)} />
          <InfoRow Icon={BriefcaseIcon} tone="bg-emerald-100 text-emerald-700" label={t("account.employer")} value={user.employerName ?? t("account.notSet")} />
          <InfoRow Icon={ShieldIcon} tone="bg-sky-100 text-sky-700" label={t("account.insurancePlan")} value={planName ?? t("account.notSet")} />
          <InfoRow
            Icon={UserIcon}
            tone="bg-violet-100 text-violet-700"
            label={t("account.chargeableIncome")}
            value={`${t("account.perYear", { amount: formatRM(user.estAnnualChargeableIncomeSen) })}${user.marginalTaxRatePercent != null ? ` · ${user.marginalTaxRatePercent}%` : ""}`}
          />
        </div>
        <div className="border-t border-stone-100 px-5 py-3">
          <a href="#/profile" className="text-sm font-semibold text-brand-700 hover:underline">
            {t("account.editProfile")}
          </a>
        </div>
      </section>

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

      <CardGrid title={t("settings.groups.manage")} cards={MANAGE} />
      <CardGrid title={t("settings.groups.data")} cards={DATA} />

      <section>
        <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-ink-faint">{t("theme.title")}</h3>
        <div className="card flex gap-1 p-1.5" role="radiogroup" aria-label={t("theme.title")}>
          {(["light", "dark"] as const).map((mode) => {
            const on = theme === mode;
            const Icon = mode === "light" ? SunIcon : MoonIcon;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setTheme(mode)}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${on ? "bg-brand-600 text-white shadow-pop" : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"}`}
              >
                <Icon className="h-5 w-5" />
                {t(`theme.${mode}`)}
              </button>
            );
          })}
        </div>
      </section>

      <CardGrid title={t("settings.groups.help")} cards={HELP} />
    </div>
  );
}

function CardGrid({ title, cards }: { title: string; cards: CardDef[] }) {
  const { t } = useTranslation();
  return (
    <section>
      <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-ink-faint">{title}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(({ id, href, Icon, tone }) => (
          <a key={id} href={href} className="card flex flex-col gap-3 p-4 transition-colors hover:border-brand-300 hover:bg-brand-50/40">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}>
              <Icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold text-ink">{t(`settings.cards.${id}.title`)}</span>
              <span className="mt-0.5 block text-xs leading-snug text-ink-faint">{t(`settings.cards.${id}.hint`)}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** "3 months" / "12 days": how long this profile has been tracking, from its creation time (UTC). */
function trackingText(createdAt: string, t: TFunction): string {
  const start = new Date(createdAt.replace(" ", "T") + "Z");
  if (Number.isNaN(start.getTime())) return "—";
  const days = Math.max(0, Math.floor((Date.now() - start.getTime()) / 86_400_000));
  const since = formatDate(createdAt.slice(0, 10));
  const span =
    days < 31
      ? t("settings.duration.days", { count: Math.max(1, days) })
      : days < 365
        ? t("settings.duration.months", { count: Math.floor(days / 30.44) })
        : t("settings.duration.years", { count: Math.floor(days / 365.25) });
  return t("settings.trackingValue", { span, since });
}

function SettingsSectionPage({ section }: { section: SettingsSection }) {
  const { t } = useTranslation();
  const refs = useLedgerRefs();
  // The Family section is the profile editor: it brings its own header.
  if (section === "family") return <ProfilePage />;
  const body = (() => {
    switch (section) {
      case "accounts":
        return <AccountsList accounts={refs.accounts} loading={refs.loading} error={refs.error} currencies={refs.currencyCodes} onChanged={refs.refresh} />;
      case "groups":
        return <GroupsSection />;
      case "budget":
        return <BudgetSection categories={refs.categories} />;
      case "currencies":
        return <CurrenciesSection />;
      case "categories":
        return <CategoriesSection />;
      case "recurring":
        return <RecurringSection accounts={refs.accounts} categories={refs.categories} />;
      case "instalments":
        return <InstalmentsSection accounts={refs.accounts} categories={refs.categories} />;
      case "claim-back":
        return <ClaimPacks />;
      case "statement-import":
        return <CsvImport accounts={refs.accounts} categories={refs.categories} onImported={refs.refresh} />;
      case "data":
        return <DataSection />;
      case "tutorials":
        return <TutorialsSection />;
      case "whats-new":
        return <WhatsNewSection />;
    }
  })();
  return (
    <div>
      <PageHeader back={{ href: "#/settings", label: t("nav.settings") }} title={t(`settings.cards.${section}.title`)} subtitle={t(`settings.cards.${section}.hint`)} />
      {body}
    </div>
  );
}

function InfoRow({ Icon, tone, label, value }: { Icon: IconType; tone: string; label: string; value: string }) {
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

function LinkRow({ href, Icon, tone, title, detail, meta }: { href: string; Icon: IconType; tone: string; title: string; detail: string; meta: string | null }) {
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
