import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { api } from "./api/client";
import { BankIcon, HomeIcon, MoonIcon, PercentIcon, RefreshIcon, SettingsIcon, SunIcon } from "./components/Icons";
import ProfilePicker from "./components/ProfilePicker";
import Tour from "./components/Tour";
import { Button, ErrorBanner, ToastProvider, useConfirm, useToast } from "./components/ui";
import { AppStateProvider, useAppState } from "./lib/appState";
import { navigate, useRoute, type Route } from "./lib/router";
import { useTheme } from "./lib/theme";
import { startTour } from "./lib/tour";
import AboutPage from "./pages/AboutPage";
import HomePage from "./pages/HomePage";
import AccountsPage from "./pages/AccountsPage";
import SettingsPage from "./pages/SettingsPage";
import SnapPage from "./pages/SnapPage";
import ReceiptsPage from "./pages/ReceiptsPage";
import ReceiptPage from "./pages/ReceiptPage";
import PolicyPage from "./pages/PolicyPage";
import ProfilePage from "./pages/ProfilePage";
import TaxOverallPage from "./pages/TaxOverallPage";
import JourneyPage from "./pages/JourneyPage";
import StatementPage from "./pages/StatementPage";
import { LANGUAGES, storeLanguage, type Language } from "./i18n";
import "./i18n";

type Tab = "home" | "accounts" | "tax" | "settings";

/** The four tabs: a left sidebar from the md breakpoint up, a bottom bar on phones. */
const NAV: { tab: Tab; href: string; labelKey: string; Icon: ComponentType<{ className?: string }> }[] = [
  { tab: "home", href: "/home", labelKey: "nav.home", Icon: HomeIcon },
  { tab: "accounts", href: "/accounts", labelKey: "nav.accounts", Icon: BankIcon },
  { tab: "tax", href: "/journey", labelKey: "nav.tax", Icon: PercentIcon },
  { tab: "settings", href: "/settings", labelKey: "nav.settings", Icon: SettingsIcon },
];

/** Which tab a page belongs to. */
function tabOf(route: Route): Tab {
  switch (route.name) {
    case "accounts":
    case "home":
    case "settings":
      return route.name;
    case "journey":
    case "journeyStep":
    case "taxOverall":
    case "receipts":
    case "receipt":
      return "tax";
    case "handbook":
    case "insurance":
    case "profile":
    case "statement":
    case "about":
      return "settings";
    default:
      return "home"; // Insights (#/dashboard), snap and unknown pages hang off Home
  }
}

/** Journey / Overall / Receipts: the three sub-tabs at the top of the Tax tab. */
const TAX_TABS: { id: "journey" | "overall" | "receipts"; href: string; labelKey: string }[] = [
  { id: "journey", href: "#/journey", labelKey: "tax.journey" },
  { id: "overall", href: "#/tax", labelKey: "tax.overall" },
  { id: "receipts", href: "#/receipts", labelKey: "tax.receipts" },
];

function taxTabOf(route: Route): "journey" | "overall" | "receipts" {
  if (route.name === "taxOverall") return "overall";
  if (route.name === "receipts" || route.name === "receipt") return "receipts";
  return "journey";
}

export default function App() {
  return (
    <ToastProvider>
      <AppStateProvider>
        <Shell />
      </AppStateProvider>
    </ToastProvider>
  );
}

function Shell() {
  const route = useRoute();
  const { gate, profile, profileError, reload, activeProfile, demoFilling } = useAppState();
  const active = tabOf(route);
  // The profile picker is a full-width screen of its own, without the navigation.
  const picking = gate === "pick";
  const { t } = useTranslation();

  return (
    <div className="min-h-screen bg-mist">
      {!picking && <SideNav active={active} showLinks={gate === "ready"} />}
      <div className={picking ? "" : "md:pl-56 lg:pl-64"}>
        <Header />
        <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-5 sm:px-6 md:pb-12 lg:max-w-[60vw]">
          {profileError && (gate !== "ready" || !profile) ? (
            <div className="space-y-4">
              <ErrorBanner message={t("common.serverDown", { error: profileError })} onRetry={reload} />
              <div className="card flex flex-col items-center gap-3 p-8 text-center">
                <p className="text-sm text-ink-soft">
                  {t("common.serverDownHint")} <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">npm run dev</code>{" "}
                  <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">server/</code>.
                </p>
                <Button variant="secondary" onClick={reload}>
                  <RefreshIcon className="h-4 w-4" /> {t("actions.retry")}
                </Button>
              </div>
            </div>
          ) : gate === "loading" ? null : gate === "pick" ? (
            route.name === "about" ? (
              <AboutPage />
            ) : (
              <ProfilePicker />
            )
          ) : (
            <>
              {demoFilling && (
                <p role="status" className="mb-4 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-800">
                  {t("header.demoFilling")}
                </p>
              )}
              {active === "tax" && <TaxTabs current={taxTabOf(route)} />}
              <AnimatePresence mode="wait">
                <motion.div key={routeKey(route)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                  <Page route={route} />
                </motion.div>
              </AnimatePresence>
            </>
          )}
        </main>
      </div>
      {gate === "ready" && <BottomNav active={active} />}
      {gate === "ready" && activeProfile?.isDemo && <Tour />}
    </div>
  );
}

function routeKey(route: Route): string {
  if (route.name === "receipt") return `receipt-${route.id}`;
  if (route.name === "journeyStep") return `journey-${route.step}`;
  if (route.name === "settings") return `settings-${route.section ?? "main"}`;
  if (route.name === "dashboard") return "home"; // same page, so the chosen period survives the switch
  // Accounts and Goals share one key (the route name), so switching between them keeps the page and its data.
  return route.name;
}

function TaxTabs({ current }: { current: "journey" | "overall" | "receipts" }) {
  const { t } = useTranslation();
  return (
    <div role="tablist" aria-label={t("nav.tax")} className="mb-5 flex gap-1 rounded-2xl border border-stone-200 bg-surface p-1 shadow-card">
      {TAX_TABS.map((tab) => {
        const on = tab.id === current;
        return (
          <a
            key={tab.id}
            role="tab"
            aria-selected={on}
            href={tab.href}
            className={`flex-1 rounded-xl px-3 py-2 text-center text-sm font-semibold transition-colors ${on ? "bg-brand-600 text-white shadow-pop" : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"}`}
          >
            {t(tab.labelKey)}
          </a>
        );
      })}
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case "home":
      return <HomePage view="transactions" />;
    case "snap":
      return <SnapPage />;
    case "accounts":
      return <AccountsPage tab={route.tab} />;
    case "dashboard":
      return <HomePage view="insights" />;
    case "taxOverall":
      return <TaxOverallPage />;
    case "journey":
      return <JourneyPage />;
    case "journeyStep":
      return <JourneyPage step={route.step} />;
    case "receipts":
      return <ReceiptsPage />;
    case "receipt":
      return <ReceiptPage id={route.id} />;
    case "statement":
      return <StatementPage />;
    case "settings":
      return <SettingsPage section={route.section} />;
    case "handbook":
      return <PolicyPage kind="company" />;
    case "insurance":
      return <PolicyPage kind="insurance" />;
    case "profile":
      return <ProfilePage />;
    case "about":
      return <AboutPage />;
    default:
      return (
        <div className="card p-8 text-center">
          <p className="font-bold">Page not found</p>
          <Button className="mt-3" onClick={() => navigate("/")}>
            Go home
          </Button>
        </div>
      );
  }
}

function Logo() {
  return (
    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 shadow-pop">
      <span className="text-lg font-extrabold leading-none text-white">J</span>
    </div>
  );
}

function Header() {
  const { ai, profile, reload, setProfile, gate, activeProfile, openPicker, refreshProfiles, chooseProfile } = useAppState();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const { t, i18n } = useTranslation();
  const { theme, toggle } = useTheme();
  const pill = !ai
    ? null
    : ai.configured && ai.reachable
      ? { text: t("header.aiConnected"), dot: "bg-emerald-500", tip: `Receipts: ${ai.receiptModel} · Documents: ${ai.docModel}` }
      : ai.configured
        ? { text: t("header.aiUnreachable"), dot: "bg-amber-500", tip: t("header.offlineMode") }
        : { text: t("header.offlineMode"), dot: "bg-amber-500", tip: t("header.offlineMode") };

  const reset = async () => {
    const ok = await confirm({
      title: t("header.resetDemo") + "?",
      body: t("header.resetBody"),
      confirmLabel: t("header.resetDemo"),
      danger: true,
    });
    if (!ok) return;
    try {
      if (!activeProfile) return;
      const { profile: fresh } = await api.resetDemoProfile(activeProfile.id);
      await refreshProfiles();
      chooseProfile(fresh.id);
      toast.success(t("header.resetDone"));
      navigate("/");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // Language is remembered per user: localStorage immediately, profile when the API is up.
  const changeLanguage = (lang: Language) => {
    i18n.changeLanguage(lang);
    storeLanguage(lang);
    document.documentElement.lang = lang;
    if (profile) {
      api.updateProfile({ language: lang }).then(setProfile).catch(() => {});
    }
  };

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:max-w-[60vw]">
        {/* The sidebar carries the logo from md up, except on the profile picker, which has no sidebar. */}
        <a href="#/" className={`flex items-center gap-2.5 ${gate === "pick" ? "" : "md:hidden"}`}>
          <Logo />
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">JimatKu</h1>
            <p className="-mt-0.5 hidden text-[11px] font-medium text-ink-faint sm:block">{t("header.tagline")}</p>
          </div>
        </a>
        <div className="ml-auto flex items-center gap-1.5">
          {/* From md up the sidebar shows who is signed in. */}
          {gate === "ready" && activeProfile && (
            <button
              type="button"
              onClick={openPicker}
              title={t("profiles.switch")}
              aria-label={t("profiles.switch")}
              className="flex max-w-[9.5rem] items-center gap-1.5 rounded-xl border border-stone-200 bg-white p-1 sm:pr-2.5 text-xs font-bold text-ink-soft transition-colors hover:bg-brand-50 hover:text-brand-700 md:hidden"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-extrabold text-brand-700">
                {activeProfile.name.trim().charAt(0).toUpperCase() || "?"}
              </span>
              <span className="hidden truncate sm:inline">{activeProfile.isDemo ? t("profiles.demoBadge") : activeProfile.name.split(" ")[0]}</span>
            </button>
          )}
          <LanguageSwitcher current={i18n.language as Language} onChange={changeLanguage} />
          {pill && (
            <span className="chip border border-stone-200 bg-white py-1 text-ink-soft" title={pill.tip}>
              <span className={`h-2 w-2 rounded-full ${pill.dot}`} />
              <span className="hidden sm:inline">{pill.text}</span>
            </span>
          )}
          {import.meta.env.DEV && gate === "ready" && activeProfile?.isDemo && (
            <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={reset} title={t("header.resetDemo")}>
              <span className="hidden sm:inline">{t("header.resetDemo")}</span>
              <span className="sm:hidden">{t("header.resetDemo")}</span>
            </Button>
          )}
          <button
            type="button"
            onClick={toggle}
            title={theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark")}
            aria-label={theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark")}
            className="rounded-xl p-2 text-ink-faint transition-colors hover:bg-brand-50 hover:text-brand-700"
          >
            {theme === "dark" ? <MoonIcon className="h-5 w-5" /> : <SunIcon className="h-5 w-5" />}
          </button>
          <button
            onClick={reload}
            title={t("header.refresh")}
            className="rounded-xl p-2 text-ink-faint transition-colors hover:bg-brand-50 hover:text-brand-700"
          >
            <RefreshIcon className="h-5 w-5" />
          </button>
        </div>
      </div>
      {dialog}
    </header>
  );
}

/** Always-visible language switch (proposal section 7): EN / BM, as a dropdown. */
function LanguageSwitcher({ current, onChange }: { current: Language; onChange: (lang: Language) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  // Listen on the document: the header's backdrop blur would trap a full-screen click catcher inside the header.
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const SHORT: Record<Language, string> = { en: "ENG", ms: "BM" };
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("header.language")}
        className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-bold text-ink-soft transition-colors hover:bg-brand-50 hover:text-brand-700"
      >
        {SHORT[current]}
        <svg viewBox="0 0 12 12" className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <div role="listbox" className="absolute right-0 z-50 mt-1.5 w-36 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-pop">
          {LANGUAGES.map((lang) => (
            <button
              key={lang}
              role="option"
              aria-selected={lang === current}
              onClick={() => {
                setOpen(false);
                onChange(lang);
              }}
              className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                lang === current ? "bg-brand-50 text-brand-700" : "text-ink hover:bg-stone-50"
              }`}
            >
              {t(`lang.${lang}`)}
              {lang === current && <span className="text-brand-600">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SideNav({ active, showLinks }: { active: Tab; showLinks: boolean }) {
  const { t } = useTranslation();
  const { activeProfile, openPicker } = useAppState();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-stone-200/80 bg-white md:flex lg:w-64">
      <a href="#/" className="flex items-center gap-2.5 px-5 pb-5 pt-6">
        <Logo />
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink">JimatKu</h1>
          <p className="-mt-0.5 hidden whitespace-nowrap text-xs font-medium text-ink-soft lg:block">{t("header.tagline")}</p>
        </div>
      </a>
      {showLinks && activeProfile && (
        <button
          type="button"
          onClick={openPicker}
          title={t("profiles.switch")}
          aria-label={`${activeProfile.name}. ${t("profiles.switch")}`}
          className="mx-3 mb-6 flex items-center gap-3 rounded-xl border border-ink-faint/70 px-3 py-3 text-left transition-colors hover:border-brand-600 hover:bg-brand-50 dark:border-ink-soft dark:hover:border-brand-600"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-extrabold text-brand-700">{activeProfile.name.trim().charAt(0).toUpperCase() || "?"}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-ink">{activeProfile.name}</span>
            <span className="block truncate text-xs text-ink-soft">{activeProfile.isDemo ? t("profiles.demoBadge") : (activeProfile.employerName ?? t("profiles.noEmployer"))}</span>
          </span>
        </button>
      )}
      {showLinks && (
        <nav aria-label="Main" className="flex flex-col gap-3 px-3">
          {NAV.map(({ tab, href, labelKey, Icon }) => {
            const on = active === tab;
            return (
              <a
                key={tab}
                href={`#${href}`}
                aria-current={on ? "page" : undefined}
                className={`relative flex min-h-12 items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition-colors ${
                  on ? "text-white" : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"
                }`}
              >
                {on && <motion.span layoutId="side-nav-pill" className="absolute inset-0 rounded-xl bg-brand-600 shadow-pop" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
                <Icon className="relative h-5 w-5 shrink-0" />
                <span className="relative">{t(labelKey)}</span>
              </a>
            );
          })}
        </nav>
      )}
      {showLinks && (
        <div className="mt-auto flex flex-col items-start px-3 pb-4 text-sm font-semibold text-ink-soft">
          {activeProfile?.isDemo && (
            <button type="button" className="min-h-10 rounded-xl px-3 hover:bg-brand-50 hover:text-brand-700" onClick={startTour}>
              {t("tour.start")}
            </button>
          )}
          <a href="#/about" className="flex min-h-10 items-center rounded-xl px-3 hover:bg-brand-50 hover:text-brand-700">
            {t("about.title")}
          </a>
        </div>
      )}
    </aside>
  );
}

function BottomNav({ active }: { active: Tab }) {
  const { t } = useTranslation();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full bg-gradient-to-t from-mist via-mist/70 to-transparent" />
      <div className="relative mx-auto w-full max-w-3xl px-4 pb-3 sm:px-6 sm:pb-4 lg:max-w-[60vw]">
        <div className="flex justify-around gap-1 rounded-2xl border border-stone-200 bg-white/95 p-1.5 shadow-card backdrop-blur sm:p-2">
          {NAV.map(({ tab, href, labelKey, Icon }) => {
            const on = active === tab;
            return (
              <a
                key={tab}
                href={`#${href}`}
                aria-current={on ? "page" : undefined}
                className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-2 transition-colors sm:flex-row sm:justify-center sm:gap-1 sm:px-2 sm:py-2.5 ${
                  on ? "text-white" : "text-ink-faint hover:bg-brand-50 hover:text-brand-700"
                }`}
              >
                {on && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-xl bg-brand-600 shadow-pop" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
                <Icon className="relative h-5 w-5 sm:h-6 sm:w-6" />
                <span className="relative text-[10px] font-semibold sm:text-xs">{t(labelKey)}</span>
              </a>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
