import { AsyncLocalStorage } from "node:async_hooks";

/** The profile used when nothing selects one (tests, scripts, the pre-profiles API). */
export const DEFAULT_USER_ID = 1;

const store = new AsyncLocalStorage<number>();

/**
 * The profile (users.id) the current request acts for. Set per request by the profile
 * middleware and carried through awaits and timers started from it; outside a request
 * (tests, scripts) it is the default profile.
 */
export function currentUserId(): number {
  return store.getStore() ?? DEFAULT_USER_ID;
}

/** Run `fn` (including work it schedules) as the given profile. */
export function runAsUser<T>(userId: number, fn: () => T): T {
  return store.run(userId, fn);
}
