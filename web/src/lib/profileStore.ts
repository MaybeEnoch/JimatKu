/**
 * Which profile this browser is acting for. The id lives in localStorage (so other tabs
 * notice a switch) and in a cookie, which the server reads on every /api request, including
 * <img>/<iframe> file URLs that cannot carry a header.
 */
export const PROFILE_KEY = "jimatku.profile";
const COOKIE = "jimatku_profile";

export function readActiveProfile(): number | null {
  try {
    const n = Number(localStorage.getItem(PROFILE_KEY));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function writeActiveProfile(id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(PROFILE_KEY);
    else localStorage.setItem(PROFILE_KEY, String(id));
  } catch {
    /* private mode: the cookie below still works for this tab */
  }
  document.cookie =
    id === null
      ? `${COOKIE}=; path=/; max-age=0; SameSite=Lax`
      : `${COOKIE}=${id}; path=/; max-age=31536000; SameSite=Lax`;
}
