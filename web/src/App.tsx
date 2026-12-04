import { useCallback, useEffect, useState } from "react";
import { api, type Balances, type Claim, type Profile, type Receipt, type Reminder } from "./api/client";
import UploadPage from "./pages/UploadPage";
import DashboardPage from "./pages/DashboardPage";
import { CameraIcon, ChartIcon, RefreshIcon } from "./components/Icons";
import { Button, ErrorBanner, SkeletonCard } from "./components/ui";

type Tab = "snap" | "dashboard";

interface Data {
  profile: Profile | null;
  balances: Balances | null;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  error: string;
  loading: boolean;
}

const initialData: Data = {
  profile: null,
  balances: null,
  reminders: [],
  receipts: [],
  claims: [],
  error: "",
  loading: true,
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
      setData({ profile, balances, reminders, receipts, claims, error: "", loading: false });
    } catch (e) {
      setData((d) => ({ ...d, error: (e as Error).message, loading: false }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="min-h-screen bg-mist">
      <Header onRefresh={refresh} />

      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 md:pb-10">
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
              ) : (
                <DashboardPage
                  balances={data.balances}
                  reminders={data.reminders}
                  receipts={data.receipts}
                  claims={data.claims}
                  onChanged={refresh}
                />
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
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Logo />
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-ink">JimatKu</h1>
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
  ];
  return (
    <>
      {/* Mobile: floating bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="mx-auto grid w-full max-w-3xl grid-cols-2">
          {items.map(({ key, label, Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                onClick={() => onTabChange(key)}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold transition-colors ${
                  active ? "text-brand-700" : "text-ink-faint"
                }`}
              >
                <span
                  className={`rounded-full px-5 py-1 transition-colors ${
                    active ? "bg-brand-50" : "bg-transparent"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                {label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Desktop: segmented control under the header */}
      <div className="hidden md:block">
        <div className="fixed top-[64px] inset-x-0 z-10 hidden justify-center md:flex">
          <div className="flex gap-1 rounded-full border border-stone-200 bg-white p-1 shadow-card">
            {items.map(({ key, label, Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  onClick={() => onTabChange(key)}
                  className={`flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all ${
                    active
                      ? "bg-brand-600 text-white shadow-pop"
                      : "text-ink-soft hover:bg-brand-50 hover:text-brand-700"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
