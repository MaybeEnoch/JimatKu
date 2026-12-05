import { AnimatePresence, motion } from "framer-motion";
import type { ComponentType } from "react";
import { api } from "./api/client";
import { CameraIcon, ChartIcon, ListIcon, RefreshIcon, UserIcon } from "./components/Icons";
import { Button, ErrorBanner, ToastProvider, useConfirm, useToast } from "./components/ui";
import { AppStateProvider, useAppState } from "./lib/appState";
import { navigate, useRoute, type Route } from "./lib/router";
import DashboardPage from "./pages/DashboardPage";
import SnapPage from "./pages/SnapPage";
import ReceiptsPage from "./pages/ReceiptsPage";
import ReceiptPage from "./pages/ReceiptPage";
import PolicyPage from "./pages/PolicyPage";
import ProfilePage from "./pages/ProfilePage";
import AccountPage from "./pages/AccountPage";

/**
 * Main navigation: Snap first, then the dashboard, receipts and account.
 * A left sidebar from the md breakpoint up; the team's bottom pill bar on phones.
 */
const NAV: { route: "snap" | "dashboard" | "receipts" | "account"; href: string; label: string; Icon: ComponentType<{ className?: string }> }[] = [
  { route: "snap", href: "/snap", label: "Snap", Icon: CameraIcon },
  { route: "dashboard", href: "/dashboard", label: "Dashboard", Icon: ChartIcon },
  { route: "receipts", href: "/receipts", label: "Receipts", Icon: ListIcon },
  { route: "account", href: "/account", label: "Account", Icon: UserIcon },
];

/** Which bottom tab a page belongs to. */
function tabOf(route: Route): string {
  switch (route.name) {
    case "receipt":
      return "receipts";
    case "handbook":
    case "insurance":
    case "profile":
      return "account";
    default:
      return route.name;
  }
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
  const { profile, profileError, reload } = useAppState();
  const active = tabOf(route);

  return (
    <div className="min-h-screen bg-mist">
      <SideNav active={active} />
      <div className="md:pl-56 lg:pl-64">
        <Header />
        <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-5 sm:px-6 md:pb-12 lg:max-w-[60vw]">
          {profileError && !profile ? (
            <div className="space-y-4">
              <ErrorBanner message={`Can't reach the JimatKu server (${profileError}).`} onRetry={reload} />
              <div className="card flex flex-col items-center gap-3 p-8 text-center">
                <p className="text-sm text-ink-soft">
                  Is the API running? Start it with <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">npm run dev</code> in{" "}
                  <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">server/</code>.
                </p>
                <Button variant="secondary" onClick={reload}>
                  <RefreshIcon className="h-4 w-4" /> Retry
                </Button>
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={route.name === "receipt" ? `receipt-${route.id}` : route.name} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {route.name === "snap" && profile && <Greeting name={profile.user.name} />}
                <Page route={route} />
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>
      <BottomNav active={active} />
    </div>
  );
}

function Greeting({ name }: { name: string }) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="mb-5">
      <p className="text-sm font-medium text-ink-soft">{greeting},</p>
      <p className="text-2xl font-extrabold tracking-tight text-ink">{name.split(" ")[0]}</p>
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case "dashboard":
      return <DashboardPage />;
    case "snap":
      return <SnapPage />;
    case "receipts":
      return <ReceiptsPage />;
    case "receipt":
      return <ReceiptPage id={route.id} />;
    case "handbook":
      return <PolicyPage kind="company" />;
    case "insurance":
      return <PolicyPage kind="insurance" />;
    case "profile":
      return <ProfilePage />;
    case "account":
      return <AccountPage />;
    default:
      return (
        <div className="card p-8 text-center">
          <p className="font-bold">Page not found</p>
          <Button className="mt-3" onClick={() => navigate("/")}>
            Go to Snap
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
  const { ai, reload } = useAppState();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const pill = !ai
    ? null
    : ai.configured && ai.reachable
      ? { text: "ILMU AI connected", dot: "bg-emerald-500", tip: `Receipts: ${ai.receiptModel} · Documents: ${ai.docModel}` }
      : ai.configured
        ? { text: "ILMU AI unreachable", dot: "bg-amber-500", tip: "Example files use saved results" }
        : { text: "Offline demo mode", dot: "bg-amber-500", tip: "Example files use saved results" };

  const reset = async () => {
    const ok = await confirm({
      title: "Reset demo data?",
      body: "This deletes every receipt, claim and uploaded file and restores the demo profile, handbook and insurance settings.",
      confirmLabel: "Reset demo",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.reset();
      toast.success("Demo data restored");
      reload();
      navigate("/");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6 md:justify-end lg:max-w-[60vw]">
        {/* The sidebar carries the logo from md up. */}
        <a href="#/" className="flex items-center gap-2.5 md:hidden">
          <Logo />
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">JimatKu</h1>
            <p className="-mt-0.5 hidden text-[11px] font-medium text-ink-faint sm:block">One receipt, three claims</p>
          </div>
        </a>
        <div className="flex items-center gap-1.5">
          {pill && (
            <span className="chip border border-stone-200 bg-white py-1 text-ink-soft" title={pill.tip}>
              <span className={`h-2 w-2 rounded-full ${pill.dot}`} />
              <span className="hidden sm:inline">{pill.text}</span>
              <span className="sm:hidden">{pill.text.startsWith("ILMU AI connected") ? "AI" : "Offline"}</span>
            </span>
          )}
          {import.meta.env.DEV && (
            <Button size="sm" variant="ghost" onClick={reset} title="Reset demo data">
              <span className="hidden sm:inline">Reset demo</span>
              <span className="sm:hidden">Reset</span>
            </Button>
          )}
          <button
            onClick={reload}
            title="Refresh data"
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

function SideNav({ active }: { active: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-stone-200/80 bg-white md:flex lg:w-64">
      <a href="#/" className="flex items-center gap-2.5 px-5 py-4">
        <Logo />
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink">JimatKu</h1>
          <p className="-mt-0.5 hidden whitespace-nowrap text-xs font-medium text-ink-soft lg:block">One receipt, three claims</p>
        </div>
      </a>
      <nav aria-label="Main" className="flex flex-col gap-1 px-3 pt-2">
        {NAV.map(({ route, href, label, Icon }) => {
          const on = active === route;
          return (
            <a
              key={route}
              href={`#${href}`}
              aria-current={on ? "page" : undefined}
              className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                on ? "text-white" : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"
              }`}
            >
              {on && <motion.span layoutId="side-nav-pill" className="absolute inset-0 rounded-xl bg-brand-600 shadow-pop" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
              <Icon className="relative h-5 w-5 shrink-0" />
              <span className="relative">{label}</span>
            </a>
          );
        })}
      </nav>
    </aside>
  );
}

function BottomNav({ active }: { active: string }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full bg-gradient-to-t from-mist via-mist/70 to-transparent" />
      <div className="relative mx-auto w-full max-w-3xl px-4 pb-3 sm:px-6 sm:pb-4 lg:max-w-[60vw]">
        <div className="flex justify-around gap-1 rounded-2xl border border-stone-200 bg-white/95 p-1.5 shadow-card backdrop-blur sm:p-2">
          {NAV.map(({ route, href, label, Icon }) => {
            const on = active === route;
            return (
              <a
                key={route}
                href={`#${href}`}
                aria-current={on ? "page" : undefined}
                className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-xl px-2 py-2 transition-colors sm:flex-row sm:justify-center sm:gap-2 sm:py-2.5 ${
                  on ? "text-white" : "text-ink-faint hover:bg-brand-50 hover:text-brand-700"
                }`}
              >
                {on && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-xl bg-brand-600 shadow-pop" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
                <Icon className="relative h-5 w-5 sm:h-6 sm:w-6" />
                <span className="relative text-[11px] font-semibold sm:text-sm">{label}</span>
              </a>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
