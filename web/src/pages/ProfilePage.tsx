import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "../api/client";
import type { Member, UserProfile } from "../api/types";
import { FamilyIcon, PencilIcon, PlusIcon, QuestionIcon, TrashIcon } from "../components/Icons";
import { Button, Field, Modal, MoneyInput, PageHeader, SkeletonCard, Toggle, useConfirm, useToast } from "../components/ui";
import { useAppState } from "../lib/appState";
import { formatDate } from "../lib/format";

const EMPLOYMENT = [
  ["permanent_confirmed", "Permanent (confirmed)"],
  ["probation", "On probation"],
  ["contract_12m_plus", "Contract 12 months or more"],
  ["intern_or_short_contract", "Intern or short contract"],
] as const;

/** YA2026 resident bands, used only to preview the rate while typing; the server is the source of truth. */
const BANDS: [number, number][] = [
  [500000, 0],
  [2000000, 1],
  [3500000, 3],
  [5000000, 6],
  [7000000, 11],
  [10000000, 19],
  [40000000, 25],
  [60000000, 26],
  [200000000, 28],
  [Infinity, 30],
];
const previewRate = (sen: number) => BANDS.find(([upTo]) => sen <= upTo)?.[1] ?? 30;

export default function ProfilePage() {
  const { profile, setProfile, refreshProfiles } = useAppState();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [user, setUser] = useState<UserProfile | null>(profile?.user ?? null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Partial<Member> | null>(null);

  useEffect(() => setUser(profile?.user ?? null), [profile]);
  if (!profile || !user) return <SkeletonCard />;

  const saveUser = async () => {
    setSaving(true);
    try {
      const { marginalTaxRatePercent: _ignored, ...body } = user;
      void _ignored;
      setProfile(await api.updateProfile({ ...body, employerName: body.employerName ?? undefined, employmentStartDate: body.employmentStartDate ?? undefined }));
      void refreshProfiles(); // the sidebar shows the name and employer
      toast.success("Profile saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const reloadProfile = async () => setProfile(await api.profile());

  const archive = async (m: Member) => {
    const ok = await confirm({ title: `Remove ${m.name}?`, body: "Past receipts keep their history. Members with submitted or paid claims cannot be removed.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    try {
      await api.archiveMember(m.id);
      await reloadProfile();
      toast.success(`${m.name} removed`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "#/settings", label: "Settings" }} title="Profile" subtitle="Your employment and family decide which benefits and reliefs apply." />
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Name" htmlFor="name">
          <input id="name" className="input-base" value={user.name} onChange={(e) => setUser({ ...user, name: e.target.value })} />
        </Field>
        <Field label="Employer" htmlFor="employer">
          <input id="employer" className="input-base" value={user.employerName ?? ""} onChange={(e) => setUser({ ...user, employerName: e.target.value })} />
        </Field>
        <Field label="Employment type" htmlFor="etype">
          <select id="etype" className="input-base" value={user.employmentType} onChange={(e) => setUser({ ...user, employmentType: e.target.value as UserProfile["employmentType"] })}>
            {EMPLOYMENT.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Employment start date" htmlFor="start">
          <input id="start" type="date" className="input-base" value={user.employmentStartDate ?? ""} onChange={(e) => setUser({ ...user, employmentStartDate: e.target.value || null })} />
        </Field>
        <Field label="Estimated annual chargeable income" hint={`Marginal tax rate: ${previewRate(user.estAnnualChargeableIncomeSen)}% (used to estimate tax saved)`}>
          <MoneyInput valueSen={user.estAnnualChargeableIncomeSen} onChangeSen={(v) => setUser({ ...user, estAnnualChargeableIncomeSen: v ?? 0 })} />
        </Field>
        <div className="flex items-center justify-between rounded-xl border border-stone-200 px-4 py-3">
          <span className="text-sm font-semibold">Malaysian tax resident</span>
          <Toggle checked={user.taxResident} onChange={(v) => setUser({ ...user, taxResident: v })} label="Tax resident" />
        </div>
        <div className="sm:col-span-2">
          <Button onClick={saveUser} busy={saving}>
            Save profile
          </Button>
        </div>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-bold">
            <FamilyIcon /> Family members
          </h3>
          <Button size="sm" variant="secondary" onClick={() => setEditing({ relationship: "child", aliases: [], isDisabled: false, isStudying: false })}>
            <PlusIcon className="h-4 w-4" /> Add member
          </Button>
        </div>
        <ul className="mt-3 divide-y divide-stone-100">
          {profile.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {m.name} <span className="chip bg-stone-100 text-ink-soft">{m.relationship}</span>
                  {m.isDisabled && <span className="chip ml-1 bg-sky-50 text-sky-700">OKU</span>}
                  {m.isStudying && <span className="chip ml-1 bg-violet-50 text-violet-700">Studying</span>}
                </p>
                <p className="text-xs text-ink-faint">
                  Born {formatDate(m.dob)} · {m.age} years{m.aliases.length ? ` · also printed as ${m.aliases.join(", ")}` : ""}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`}>
                <PencilIcon />
              </Button>
              {m.relationship !== "self" && (
                <Button size="sm" variant="ghost" onClick={() => archive(m)} aria-label={`Remove ${m.name}`}>
                  <TrashIcon />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {editing && <MemberDialog member={editing} onClose={() => setEditing(null)} onSaved={reloadProfile} />}
      {dialog}
    </div>
  );
}

function MemberDialog({ member, onClose, onSaved }: { member: Partial<Member>; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [m, setM] = useState<Partial<Member>>(member);
  const [alias, setAlias] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!m.name || !m.dob || !m.relationship) {
      toast.error("Name, relationship and date of birth are required");
      return;
    }
    setBusy(true);
    try {
      const body = { name: m.name, relationship: m.relationship, dob: m.dob, isDisabled: !!m.isDisabled, isStudying: !!m.isStudying, aliases: m.aliases ?? [] };
      if (m.id) await api.updateMember(m.id, body);
      else await api.addMember(body);
      await onSaved();
      toast.success("Family member saved");
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={m.id ? `Edit ${member.name}` : "Add family member"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} busy={busy}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="m-name">
          <input id="m-name" className="input-base" value={m.name ?? ""} onChange={(e) => setM({ ...m, name: e.target.value })} />
        </Field>
        <Field label="Relationship" htmlFor="m-rel">
          <select id="m-rel" className="input-base" value={m.relationship} disabled={member.relationship === "self"} onChange={(e) => setM({ ...m, relationship: e.target.value as Member["relationship"] })}>
            {member.relationship === "self" && <option value="self">Self</option>}
            <option value="spouse">Spouse</option>
            <option value="child">Child</option>
            <option value="parent">Parent</option>
            <option value="grandparent">Grandparent</option>
          </select>
        </Field>
        <Field label="Date of birth" htmlFor="m-dob">
          <input id="m-dob" type="date" className="input-base" value={m.dob ?? ""} onChange={(e) => setM({ ...m, dob: e.target.value })} />
        </Field>
        <div className="space-y-2">
          <label className="flex items-center justify-between text-sm">
            <HelpTip label="Disabled (OKU)" id="m-oku-help">
              Turn on if this person is registered as disabled (OKU) with JKM. Supporting equipment you buy for them, like a wheelchair or hearing aid, can then count
              for LHDN tax relief of up to RM6,000 a year.
            </HelpTip>
            <Toggle checked={!!m.isDisabled} onChange={(v) => setM({ ...m, isDisabled: v })} label="Disabled" />
          </label>
          <label className="flex items-center justify-between text-sm">
            <HelpTip label="Studying full time" id="m-study-help">
              Turn on for a child in full-time study after school (diploma, degree or higher). Your company then keeps covering them for longer: up to age 23
              instead of 21 under the Acme handbook.
            </HelpTip>
            <Toggle checked={!!m.isStudying} onChange={(v) => setM({ ...m, isStudying: v })} label="Studying" />
          </label>
        </div>
        <div className="sm:col-span-2">
          <Field label="Names printed on receipts" hint="Helps match receipts to this person, e.g. DANISH B HAKIM">
            <div className="flex flex-wrap gap-1.5">
              {(m.aliases ?? []).map((a) => (
                <button key={a} type="button" className="chip bg-stone-100 text-ink-soft" onClick={() => setM({ ...m, aliases: (m.aliases ?? []).filter((x) => x !== a) })}>
                  {a} ×
                </button>
              ))}
              <input
                className="input-base w-48 py-1.5"
                value={alias}
                placeholder="Add a name, press Enter"
                onChange={(e) => setAlias(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && alias.trim()) {
                    e.preventDefault();
                    setM({ ...m, aliases: [...new Set([...(m.aliases ?? []), alias.trim()])] });
                    setAlias("");
                  }
                }}
              />
            </div>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

const TIP_WIDTH = 240;

/**
 * A label with a small question mark at its top-right corner. Hovering the mark, or focusing or tapping it, shows a short explanation.
 * The note is drawn in a portal so the dialog's scroll area can't clip it, and it sits inside a <label>, so a click on the mark is kept
 * from flipping the switch.
 */
function HelpTip({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const below = r.top < 150;
    setPos({ left: Math.max(8, Math.min(r.left - 12, window.innerWidth - TIP_WIDTH - 8)), top: below ? r.bottom + 8 : r.top - 8, below });
  };
  const hide = () => setPos(null);

  // The note is placed once; hide it rather than leave it floating when the page or dialog scrolls.
  useEffect(() => {
    if (!pos) return;
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [pos]);

  return (
    <span className="inline-flex items-start gap-0.5">
      {label}
      <span
        role="button"
        tabIndex={0}
        aria-label={`What does ${label} mean?`}
        aria-describedby={id}
        onMouseEnter={(e) => show(e.currentTarget)}
        onMouseLeave={hide}
        onFocus={(e) => show(e.currentTarget)}
        onBlur={hide}
        onClick={(e) => {
          e.preventDefault();
          show(e.currentTarget);
        }}
        onKeyDown={(e) => e.key === "Escape" && hide()}
        className="-mt-1 cursor-help rounded-full text-ink-faint outline-none transition-colors hover:text-brand-700 focus-visible:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <QuestionIcon className="h-3.5 w-3.5" />
      </span>
      {createPortal(
        <span
          role="tooltip"
          id={id}
          hidden={!pos}
          style={pos ? { left: pos.left, top: pos.top, width: TIP_WIDTH, transform: pos.below ? undefined : "translateY(-100%)" } : undefined}
          className="pointer-events-none fixed z-[70] rounded-xl bg-ink px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg"
        >
          {children}
        </span>,
        document.body
      )}
    </span>
  );
}
