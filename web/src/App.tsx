import { useCallback, useEffect, useState } from "react";
import { api, type Balances, type Claim, type Profile, type Receipt, type Reminder } from "./api/client";
import UploadPage from "./pages/UploadPage";
import DashboardPage from "./pages/DashboardPage";
import AccountPage from "./pages/AccountPage";
import { CameraIcon, ChartIcon, RefreshIcon, UserIcon } from "./components/Icons";
import { Button, ErrorBanner, SkeletonCard } from "./components/ui";

type Tab = "snap" | "dashboard" | "account";

interface Data {
  profile: Profile | null;
  balances: Balances | null;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  error: string;
}

const initialData: Data = {
  profile: null,
  balances: null,
  reminders: [],
  receipts: [],
  claims: [],
  error: "",
};

export default function App() {
  const [tab, setTab] = useState<Tab>("snap");
  const [data, setData] = useState<Data>(initialData);

  const refresh = useCallback(async () => {
    try {
      const [profile, balances, reminders, receipts, claims] = await Promise.all([
        api.profile(),
        api.balances(),
        api.reminders(),
        api.receipts(),
        api.claims({ all: true }),
      ]);
      setData({ profile, balances, reminders, receipts, claims, error: "" });
    } catch (e) {
      setData((d) => ({ ...d, error: (e as Error).message }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="min-h-screen bg-mist">
      <Header onRefresh={refresh} />

      <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-5 sm:px-6 md:pb-28 lg:max-w-[60vw]">
        {data.error ? (
          <div className="space-y-4">
            <ErrorBanner message={`Can't reach the JimatKu server (${data.error}).`} />
            <div className="card flex flex-col items-center gap-3 p-8 text-center">
              <p className="text-sm text-ink-soft">
                Is the API running? Start it with{" "}
                <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">npm run dev</code> in{" "}
                <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">server/</code>.
              </p>
              <Button variant="secondary" onClick={refresh}>
                <RefreshIcon className="h-4 w-4" /> Retry
              </Button>
            </div>
          </div>
        ) : !data.profile || !data.balances ? (
          <LoadingState />
        ) : (
          <>
            <Greeting profile={data.profile} tab={tab} />
            <div className="mt-5">
              {tab === "snap" ? (
                <UploadPage profile={data.profile} onChecked={refresh} />
              ) : tab === "dashboard" ? (
                <DashboardPage
                  balances={data.balances}
                  reminders={data.reminders}
                  receipts={data.receipts}
                  claims={data.claims}
                  onChanged={refresh}
                />
              ) : (
                <AccountPage profile={data.profile} />
              )}
            </div>
          </>
        )}
      </main>

      <BottomNav tab={tab} onTabChange={setTab} />
    </div>
  );
}

function Header({ onRefresh }: { onRefresh: () => void }) {
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3 sm:px-6 lg:max-w-[60vw]">
        <div className="flex items-center gap-2.5">
          <Logo />
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">JimatKu</h1>
            <p className="-mt-0.5 hidden text-[11px] font-medium text-ink-faint sm:block">
              One receipt, three claims
            </p>
          </div>
        </div>
        <button
          onClick={onRefresh}
          title="Refresh data"
          className="rounded-xl p-2 text-ink-faint transition-colors hover:bg-brand-50 hover:text-brand-700"
        >
          <RefreshIcon className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

function Logo() {
  return (
    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 shadow-pop">
      <span className="text-lg font-extrabold leading-none text-white">J</span>
    </div>
  );
}

function Greeting({ profile, tab }: { profile: Profile; tab: Tab }) {
  if (tab !== "snap") return null;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="flex items-end justify-between">
      <div>
        <p className="text-sm font-medium text-ink-soft">{greeting},</p>
        <p className="text-2xl font-extrabold tracking-tight text-ink">
          {profile.name.split(" ")[0]}
        </p>
      </div>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="space-y-4">
      <div className="animate-pulse">
        <div className="h-4 w-24 rounded bg-stone-200" />
        <div className="mt-2 h-8 w-40 rounded bg-stone-200" />
      </div>
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}

function BottomNav({ tab, onTabChange }: { tab: Tab; onTabChange: (t: Tab) => void }) {
  const items: { key: Tab; label: string; Icon: typeof CameraIcon }[] = [
    { key: "snap", label: "Snap", Icon: CameraIcon },
    { key: "dashboard", label: "Dashboard", Icon: ChartIcon },
    { key: "account", label: "Account", Icon: UserIcon },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)]">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-full bg-gradient-to-t from-mist via-mist/70 to-transparent" />
      <div className="relative mx-auto w-full max-w-3xl px-4 pb-3 sm:px-6 sm:pb-4 lg:max-w-[60vw]">
        <div className="flex justify-around gap-1 rounded-2xl border border-stone-200 bg-white/95 p-1.5 shadow-card backdrop-blur sm:p-2">
          {items.map(({ key, label, Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                onClick={() => onTabChange(key)}
                aria-current={active ? "page" : undefined}
                className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl px-2 py-2 transition-all sm:flex-row sm:justify-center sm:gap-2 sm:py-2.5 ${
                  active
                    ? "bg-brand-600 text-white shadow-pop"
                    : "text-ink-faint hover:bg-brand-50 hover:text-brand-700"
                }`}
              >
                <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="text-[11px] font-semibold sm:text-sm">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
