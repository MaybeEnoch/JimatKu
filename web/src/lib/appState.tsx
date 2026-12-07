/**
 * App-wide state: which profile is active (and the list to switch between), that profile's
 * details (family members are needed on many pages), the AI status, and a data version that
 * bumps after a reset or a switch so pages reload.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type ProfileSummary } from "../api/client";
import type { AiStatus, ProfileResponse } from "../api/types";
import i18n, { isLanguage } from "../i18n";
import { navigate, parseRoute } from "./router";
import { PROFILE_KEY, readActiveProfile, writeActiveProfile } from "./profileStore";

/** loading: asking the server · pick: show the profile picker · ready: a profile is open. */
type Gate = "loading" | "pick" | "ready";

interface AppState {
  gate: Gate;
  profiles: ProfileSummary[];
  demoOnly: boolean;
  /** The Demo's sample data is still being added (it was just created or reset). */
  demoFilling: boolean;
  activeProfile: ProfileSummary | null;
  chooseProfile: (id: number) => void;
  openPicker: () => void;
  refreshProfiles: () => Promise<void>;
  profile: ProfileResponse | null;
  profileError: string | null;
  ai: AiStatus | null;
  version: number;
  reload: () => void;
  setProfile: (p: ProfileResponse) => void;
}

const Ctx = createContext<AppState>({
  gate: "loading",
  profiles: [],
  demoOnly: false,
  demoFilling: false,
  activeProfile: null,
  chooseProfile: () => {},
  openPicker: () => {},
  refreshProfiles: async () => {},
  profile: null,
  profileError: null,
  ai: null,
  version: 0,
  reload: () => {},
  setProfile: () => {},
});

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [demoOnly, setDemoOnly] = useState(false);
  const [demoFilling, setDemoFilling] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(readActiveProfile);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [version, setVersion] = useState(0);

  const refreshProfiles = useCallback(async () => {
    try {
      const res = await api.profiles();
      setProfiles(res.profiles);
      setDemoOnly(res.demoOnly);
      setDemoFilling(res.demoFilling === true);
      setProfileError(null);
    } catch (e) {
      setProfileError((e as Error).message);
    }
  }, []);

  // The profile list: on load, on every reload, and when the server is retried.
  useEffect(() => {
    void refreshProfiles();
    api.aiStatus().then(setAi).catch(() => setAi(null));
  }, [version, refreshProfiles]);

  // While the sample data is being added, keep reloading so it shows up by itself. The last reload is the one that finds it finished.
  const fillingHere = demoFilling && profiles?.find((p) => p.id === activeId)?.isDemo === true;
  useEffect(() => {
    if (!fillingHere) return;
    const timer = setInterval(() => setVersion((v) => v + 1), 3000);
    return () => clearInterval(timer);
  }, [fillingHere]);

  // Drop a remembered profile that no longer exists.
  useEffect(() => {
    if (!profiles) return;
    if (activeId !== null && !profiles.some((p) => p.id === activeId)) {
      writeActiveProfile(null);
      setActiveId(null);
      setProfile(null);
    }
  }, [profiles, activeId]);

  // The open profile's details.
  useEffect(() => {
    if (activeId === null || !profiles?.some((p) => p.id === activeId)) return;
    api
      .profile()
      .then((p) => {
        setProfile(p);
        setProfileError(null);
        // The server remembers the language per user; apply it unless overridden this visit.
        if (isLanguage(p.user.language) && i18n.language !== p.user.language && !localStorage.getItem("jimatku.language")) {
          void i18n.changeLanguage(p.user.language);
          document.documentElement.lang = p.user.language;
        }
      })
      .catch((e: Error) => {
        if (e instanceof ApiError && e.code === "profile_not_found") {
          writeActiveProfile(null);
          setActiveId(null);
          setProfile(null);
          void refreshProfiles();
        } else {
          setProfileError(e.message);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, activeId, profiles === null]);

  // Another tab switched profile: follow it, so this tab does not act for the wrong one.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== PROFILE_KEY) return;
      setActiveId(readActiveProfile());
      setProfile(null);
      setVersion((v) => v + 1);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const chooseProfile = useCallback((id: number) => {
    writeActiveProfile(id);
    setActiveId(id);
    setPickerOpen(false);
    setProfile(null);
    setVersion((v) => v + 1);
  }, []);

  const openPicker = useCallback(() => {
    if (parseRoute(window.location.hash).name === "about") navigate("/"); // About also shows without a profile, so it would hide the picker
    setPickerOpen(true);
  }, []);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const list = profiles ?? [];
  const activeProfile = list.find((p) => p.id === activeId) ?? null;
  const gate: Gate = profiles === null && !profileError ? "loading" : activeProfile === null || pickerOpen ? "pick" : "ready";

  return (
    <Ctx.Provider
      value={{ gate, profiles: list, demoOnly, demoFilling: fillingHere, activeProfile, chooseProfile, openPicker, refreshProfiles, profile, profileError, ai, version, reload, setProfile }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useAppState = () => useContext(Ctx);

/** Load data with loading/error state; reloads when deps or the app data version change. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const { version } = useAppState();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn()
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, ...deps]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refresh, setData };
}
