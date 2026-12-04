import { useEffect, useState } from "react";

export default function App() {
  const [health, setHealth] = useState<string>("checking…");

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d.status))
      .catch(() => setHealth("offline"));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-3xl font-bold text-slate-900">JimatKu</h1>
        <p className="mt-2 text-slate-500">
          One receipt, three checks: company benefits, insurance, tax relief.
        </p>
        <p className="mt-4 text-sm text-slate-400">
          Server status: <span className="font-mono">{health}</span>
        </p>
      </div>
    </div>
  );
}
