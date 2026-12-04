import type { Profile } from "../api/client";
import { BriefcaseIcon, ShieldIcon, UserIcon } from "../components/Icons";

interface Props {
  profile: Profile;
}

export default function AccountPage({ profile }: Props) {
  const [firstName, ...rest] = profile.name.split(" ");
  const surname = rest.join(" ");
  const initials = `${firstName.charAt(0)}${surname.charAt(0) || ""}`.toUpperCase();

  return (
    <div className="space-y-5">
      {/* Profile card */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-500 p-5 text-white">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold backdrop-blur">
            {initials}
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold tracking-tight">{profile.name}</h2>
            <p className="text-sm text-white/80">Employee · {profile.employer}</p>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <BriefcaseIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Employer</p>
              <p className="truncate text-sm font-semibold text-ink">{profile.employer}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <ShieldIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Insurance plan</p>
              <p className="truncate text-sm font-semibold text-ink">{profile.insurance_plan}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Family members */}
      <section className="card p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
            <UserIcon className="h-4 w-4" />
          </span>
          <h3 className="text-sm font-bold text-ink">Family on this account</h3>
        </div>
        <p className="mt-1 text-xs text-ink-faint">
          Receipts can be tagged for any member when you snap them.
        </p>
        <ul className="mt-4 divide-y divide-stone-100">
          {profile.family_members.map((m) => {
            const isSelf = m === profile.name;
            return (
              <li key={m} className="flex items-center gap-3 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
                  {m.charAt(0)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{m}</p>
                  <p className="text-xs text-ink-faint">
                    {isSelf ? "You (primary)" : "Dependent"}
                  </p>
                </div>
                {isSelf && (
                  <span className="chip bg-brand-50 text-brand-700">Primary</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
