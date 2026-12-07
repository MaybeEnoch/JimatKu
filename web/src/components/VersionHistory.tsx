/**
 * Version history of a handbook or insurance policy: the versions on the left, and the one you
 * view on the right, side by side with another version. On a phone the comparison replaces the list.
 */
import { useEffect, useMemo, useState } from "react";
import { policyApi, type DiffEntry, type PolicyConfig, type PolicyKind, type VersionMeta } from "../api/client";
import { formatDate } from "../lib/format";
import { lineDiff } from "../lib/lineDiff";
import { Button, ErrorBanner, Modal, SkeletonCard, StatusChip, useToast } from "./ui";

type Version = VersionMeta & { config: PolicyConfig };

/** What to compare with first: the active version, or for the active version the one before it. */
function defaultOther(versions: VersionMeta[], viewed: VersionMeta): VersionMeta | undefined {
  const active = versions.find((v) => v.status === "active");
  if (active && active.id !== viewed.id) return active;
  const others = versions.filter((v) => v.id !== viewed.id).sort((x, y) => y.version - x.version);
  return others.find((v) => v.status === "archived" && v.version < viewed.version) ?? others.find((v) => v.status === "archived") ?? others[0];
}

export default function VersionHistory({ kind, open, onClose, onActivated }: { kind: PolicyKind; open: boolean; onClose: () => void; onActivated: () => void }) {
  const toast = useToast();
  const papi = useMemo(() => policyApi(kind), [kind]);
  const [versions, setVersions] = useState<VersionMeta[] | null>(null);
  const [viewedId, setViewedId] = useState<number | null>(null);
  const [otherId, setOtherId] = useState<number | null>(null);
  // Phones show one side at a time: the list first, then the comparison after "View".
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setVersions(null);
    setComparing(false);
    papi
      .versions()
      .then((r) => {
        if (!live) return;
        const first = r.versions.find((v) => v.status === "active") ?? r.versions[0];
        setVersions(r.versions);
        setViewedId(first?.id ?? null);
        setOtherId(first ? (defaultOther(r.versions, first)?.id ?? null) : null);
      })
      .catch((e: Error) => live && toast.error(e.message));
    return () => {
      live = false;
    };
    // toast is a new object on every render; depending on it would reload forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, papi]);

  const view = (v: VersionMeta) => {
    setViewedId(v.id);
    setOtherId(defaultOther(versions ?? [], v)?.id ?? null);
    setComparing(true);
  };

  const activate = async (id: number) => {
    try {
      const r = await papi.activate(id);
      toast.success(`Version ${r.version} is now active`);
      onActivated();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Version history" wide="xl">
      {!versions ? (
        <SkeletonCard />
      ) : versions.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-faint">No versions yet.</p>
      ) : (
        <div className="md:grid md:h-[68vh] md:grid-cols-[16rem_minmax(0,1fr)] md:gap-5">
          <ul className={`space-y-2 md:block md:overflow-y-auto md:pr-1 ${comparing ? "hidden" : ""}`}>
            {versions.map((v) => {
              const on = v.id === viewedId;
              return (
                <li key={v.id} className={`rounded-xl border p-3 ${on ? "border-stone-200 md:border-brand-500 md:bg-brand-50" : "border-stone-200"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">v{v.version}</span>
                    <StatusChip status={v.status} />
                    <span className="text-xs text-ink-soft">
                      {v.source} · {formatDate(v.createdAt.slice(0, 10))}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-soft">{v.summary}</p>
                  <div className="mt-2 flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => view(v)} aria-pressed={on} aria-label={`View version ${v.version}`}>
                      View
                    </Button>
                    {v.status !== "active" && (
                      <Button size="sm" variant="ghost" onClick={() => activate(v.id)} aria-label={`Activate version ${v.version}`}>
                        Activate
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className={`min-w-0 md:flex md:min-h-0 md:flex-col ${comparing ? "" : "hidden"}`}>
            <button type="button" className="mb-3 text-sm font-semibold text-brand-700 hover:underline md:hidden" onClick={() => setComparing(false)}>
              ← All versions
            </button>
            {viewedId != null && <Comparison kind={kind} versions={versions} viewedId={viewedId} otherId={otherId} onOther={setOtherId} />}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Comparison({ kind, versions, viewedId, otherId, onOther }: { kind: PolicyKind; versions: VersionMeta[]; viewedId: number; otherId: number | null; onOther: (id: number) => void }) {
  const [tab, setTab] = useState<"changes" | "json">("changes");
  const [data, setData] = useState<{ left: Version; right: Version; changes: DiffEntry[] } | null>(null);
  const [only, setOnly] = useState<Version | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const papi = policyApi(kind);
    let live = true;
    setData(null);
    setOnly(null);
    setError(null);
    (async () => {
      if (otherId == null) {
        const v = await papi.version(viewedId);
        if (live) setOnly(v);
        return;
      }
      // Older on the left, newer on the right.
      const number = (id: number) => versions.find((v) => v.id === id)?.version ?? 0;
      const [l, r] = number(viewedId) < number(otherId) ? [viewedId, otherId] : [otherId, viewedId];
      const [left, right, diff] = await Promise.all([papi.version(l), papi.version(r), papi.versionDiff(l, r)]);
      if (live) setData({ left, right, changes: diff.changes });
    })().catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [kind, versions, viewedId, otherId]);

  const rows = useMemo(() => (data && tab === "json" ? lineDiff(JSON.stringify(data.left.config, null, 2), JSON.stringify(data.right.config, null, 2)) : []), [data, tab]);

  if (error) return <ErrorBanner message={error} />;
  if (only)
    return (
      <>
        <p className="mb-3 text-sm text-ink-soft">This is the only version, so there is nothing to compare it with yet.</p>
        <pre className="max-h-[60vh] overflow-auto rounded-xl border border-stone-200 bg-stone-50 p-3 text-[11px] text-ink md:max-h-none md:flex-1">{JSON.stringify(only.config, null, 2)}</pre>
      </>
    );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <span className="whitespace-nowrap">Compare v{versions.find((v) => v.id === viewedId)?.version} with</span>
          <select className="input-base w-auto py-1.5" value={otherId ?? ""} onChange={(e) => onOther(Number(e.target.value))}>
            {versions
              .filter((v) => v.id !== viewedId)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version} ({v.status})
                </option>
              ))}
          </select>
        </label>
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1 sm:ml-auto" role="group" aria-label="How to show the comparison">
          {(["changes", "json"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === id ? "bg-white text-ink shadow-sm" : "text-ink-soft hover:text-ink"}`}>
              {id === "changes" ? `Changes${data ? ` (${data.changes.length})` : ""}` : "Full JSON"}
            </button>
          ))}
        </div>
      </div>
      {!data ? (
        <SkeletonCard />
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-stone-200 md:max-h-none md:min-h-0 md:flex-1">
          <table className={`w-full table-fixed border-collapse text-left ${tab === "json" ? "min-w-[36rem]" : ""}`}>
            <thead className="sticky top-0 z-10 bg-stone-100 text-xs text-ink-soft">
              <tr>
                {[data.left, data.right].map((v) => (
                  <th key={v.id} scope="col" className="px-3 py-2 font-semibold">
                    <span className="font-bold text-ink">v{v.version}</span> {v.status}
                  </th>
                ))}
              </tr>
            </thead>
            {tab === "json" ? (
              <tbody className="font-mono text-[11px] leading-relaxed text-ink">
                {rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    <Line text={r.left} tone={r.changed ? "bg-rose-50 text-rose-800" : ""} />
                    <Line text={r.right} tone={r.changed ? "bg-emerald-50 text-emerald-800" : ""} />
                  </tr>
                ))}
              </tbody>
            ) : data.changes.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={2} className="px-3 py-8 text-center text-sm text-ink-soft">
                    No differences in the settings.
                  </td>
                </tr>
              </tbody>
            ) : (
              data.changes.map((c) => (
                <tbody key={c.path} className="border-t border-stone-200 text-sm">
                  <tr>
                    <th colSpan={2} scope="rowgroup" className="px-3 pt-2.5 text-xs font-semibold text-ink-soft">
                      {c.label}
                    </th>
                  </tr>
                  <tr className="align-top">
                    <Value text={c.before} tone="bg-rose-50 text-rose-800" />
                    <Value text={c.after} tone="bg-emerald-50 text-emerald-800" />
                  </tr>
                </tbody>
              ))
            )}
          </table>
        </div>
      )}
    </>
  );
}

function Line({ text, tone }: { text: string | null; tone: string }) {
  return <td className={`whitespace-pre-wrap break-words border-r border-stone-200 px-3 last:border-r-0 ${text == null ? "bg-stone-50" : tone}`}>{text}</td>;
}

function Value({ text, tone }: { text: string | null; tone: string }) {
  return (
    <td className="px-3 pb-2.5 pt-1">
      {text == null ? <span className="text-ink-soft">Not in this version</span> : <span className={`inline-block max-w-full break-words rounded-lg px-2 py-1 font-semibold ${tone}`}>{text}</span>}
    </td>
  );
}
