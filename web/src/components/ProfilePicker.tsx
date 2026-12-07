import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import { navigate } from "../lib/router";
import { useAppState } from "../lib/appState";
import { setTourSeen } from "../lib/tour";
import { Button, ErrorBanner, Field, useConfirm, useToast } from "./ui";
import DateInput from "./DateInput";

/** "Who's using JimatKu?": pick a profile, open the Demo, or create a new empty profile. */
export default function ProfilePicker() {
  const { t } = useTranslation();
  const { profiles, demoOnly, activeProfile, chooseProfile, refreshProfiles } = useAppState();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [creating, setCreating] = useState(profiles.length === 0 && !demoOnly);
  const [form, setForm] = useState({ name: "", dob: "", employerName: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasDemo = profiles.some((p) => p.isDemo);

  const openDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const { profile } = await api.openDemoProfile();
      await refreshProfiles();
      setTourSeen(false); // Opening the Demo starts the tour.
      chooseProfile(profile.id);
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { profile } = await api.createProfile({
        name: form.name.trim(),
        dob: form.dob,
        ...(form.employerName.trim() ? { employerName: form.employerName.trim() } : {}),
      });
      await refreshProfiles();
      chooseProfile(profile.id);
      // A new profile is empty: finish the details (employer, start date, income) first.
      navigate("/profile");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number, name: string) => {
    const ok = await confirm({
      title: t("profiles.deleteTitle", { name }),
      body: t("profiles.deleteBody"),
      confirmLabel: t("profiles.delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteProfile(id);
      toast.success(t("profiles.deleted"));
      await refreshProfiles();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="mx-auto w-full max-w-xl py-6 sm:py-12">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 shadow-pop">
          <span className="text-2xl font-extrabold leading-none text-white">J</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight text-ink">{t("profiles.title")}</h2>
        <p className="mt-1 text-sm text-ink-soft">{demoOnly ? t("profiles.demoOnlyNote") : t("profiles.subtitle")}</p>
      </div>

      {error && <ErrorBanner message={error} />}

      {profiles.length > 0 && (
        <ul className="space-y-2.5">
          {profiles.map((p) => (
            <li key={p.id} className="card flex items-center gap-3 p-3">
              <button
                type="button"
                onClick={() => {
                  if (p.isDemo) setTourSeen(false); // Opening the Demo starts the tour.
                  chooseProfile(p.id);
                  navigate("/");
                }}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left transition-colors hover:bg-brand-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
                aria-current={activeProfile?.id === p.id ? "true" : undefined}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-lg font-extrabold text-brand-700">
                  {p.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-bold text-ink">{p.name}</span>
                    {p.isDemo && <span className="chip bg-amber-100 py-0.5 text-[11px] text-amber-800">{t("profiles.demoBadge")}</span>}
                    {activeProfile?.id === p.id && <span className="chip bg-brand-50 py-0.5 text-[11px] text-brand-700">{t("profiles.current")}</span>}
                  </span>
                  <span className="block truncate text-xs text-ink-faint">{p.employerName || t("profiles.noEmployer")}</span>
                </span>
              </button>
              {!p.isDemo && !demoOnly && (
                <Button size="sm" variant="ghost" onClick={() => void remove(p.id, p.name)}>
                  {t("profiles.delete")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!hasDemo && (
        <div className="card mt-3 flex flex-col items-start gap-2 p-4">
          <p className="text-sm text-ink-soft">{t("profiles.demoHint")}</p>
          <Button variant="secondary" busy={busy} onClick={() => void openDemo()}>
            {t("profiles.openDemo")}
          </Button>
        </div>
      )}

      {!demoOnly &&
        (creating ? (
          <form onSubmit={create} className="card mt-3 space-y-3 p-4">
            <h3 className="font-bold text-ink">{t("profiles.newTitle")}</h3>
            <Field label={t("profiles.name")} htmlFor="new-name">
              <input id="new-name" className="input-base" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={t("profiles.dob")} htmlFor="new-dob">
              <DateInput id="new-dob" required value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
            </Field>
            <Field label={t("profiles.employer")} htmlFor="new-employer" hint={t("profiles.employerHint")}>
              <input id="new-employer" className="input-base" maxLength={200} value={form.employerName} onChange={(e) => setForm({ ...form, employerName: e.target.value })} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" busy={busy} disabled={!form.name.trim() || !form.dob}>
                {t("profiles.create")}
              </Button>
              {profiles.length > 0 && (
                <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                  {t("profiles.cancel")}
                </Button>
              )}
            </div>
            <p className="text-xs text-ink-faint">{t("profiles.localNote")}</p>
          </form>
        ) : (
          <Button className="mt-3 w-full" variant="secondary" onClick={() => setCreating(true)}>
            + {t("profiles.add")}
          </Button>
        ))}
      <p className="mt-6 text-center">
        <a href="#/about" className="inline-flex min-h-10 items-center px-3 text-sm font-bold text-brand-700 underline-offset-2 hover:underline">
          {t("about.link")}
        </a>
      </p>
      {dialog}
    </div>
  );
}
