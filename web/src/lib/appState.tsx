/**
 * App-wide state: the profile (family members are needed on many pages), the AI status,
 * and a data version that bumps after a reset or a change other pages should reload for.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { AiStatus, ProfileResponse } from "../api/types";
import i18n, { isLanguage } from "../i18n";

interface AppState {
  profile: ProfileResponse | null;
  profileError: string | null;
  ai: AiStatus | null;
  version: number;
  reload: () => void;
  setProfile: (p: ProfileResponse) => void;
}

const Ctx = createContext<AppState>({
  profile: null,
  profileError: null,
  ai: null,
  version: 0,
  reload: () => {},
  setProfile: () => {},
});

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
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
      .catch((e: Error) => setProfileError(e.message));
    api.aiStatus().then(setAi).catch(() => setAi(null));
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return <Ctx.Provider value={{ profile, profileError, ai, version, reload, setProfile }}>{children}</Ctx.Provider>;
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
