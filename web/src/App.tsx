import { useCallback, useEffect, useState } from "react";
import { api, type Balances, type Claim, type Profile, type Receipt, type Reminder } from "./api/client";
import UploadPage from "./pages/UploadPage";
import DashboardPage from "./pages/DashboardPage";

interface Data {
  profile: Profile | null;
  balances: Balances | null;
  reminders: Reminder[];
  receipts: Receipt[];
  claims: Claim[];
  error: string;
}

export default function App() {
  const [tab, setTab] = useState<"snap" | "dashboard">("snap");
  const [data, setData] = useState<Data>({
    profile: null,
    balances: null,
    reminders: [],
    receipts: [],
    claims: [],
    error: "",
  });

  const refresh = useCallback(async () => {
    try {
      const [profile, balances, reminders, receipts, claims] = await Promise.all([
        api.profile(),
        api.balances(),
        api.reminders(),
        api.receipts(),
        api.claims(true), // all statuses: submitted claims stay visible for "Mark paid"
      ]);
      setData({ profile, balances, reminders, receipts, claims, error: "" });
    } catch (e) {
      setData((d) => ({ ...d, error: (e as Error).message }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const onChecked = () => {
    refresh();
  };

  if (data.error) {
    return (
      <Shell>
        <p className="text-rose-600">
          Can't reach the JimatKu server ({data.error}). Is <code>server/ npm run dev</code> running?
        </p>
      </Shell>
    );
  }

  if (!data.profile || !data.balances) {
    return (
      <Shell>
        <p className="text-slate-400">Loading…</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <nav className="flex gap-1 -mb-px">
        {(
          [
            ["snap", "Snap a receipt"],
            ["dashboard", "Dashboard"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 ${
              tab === key
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="mt-6">
        {tab === "snap" ? (
          <UploadPage profile={data.profile} onChecked={onChecked} />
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
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-3xl px-4 py-4">
          <h1 className="text-xl font-bold text-slate-900">JimatKu</h1>
          <p className="text-xs text-slate-500">
            One receipt, three checks: company benefits · insurance · tax relief
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
    </div>
  );
}
