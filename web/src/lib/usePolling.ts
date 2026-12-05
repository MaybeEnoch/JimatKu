import { useEffect, useRef } from "react";

/**
 * Call `fn` every `intervalMs` while `active` is true, until `done(result)` is true.
 * Stops on unmount. The latest fn/done are used without restarting the timer.
 */
export function usePolling<T>(fn: () => Promise<T>, done: (result: T) => boolean, active: boolean, intervalMs = 1000): void {
  const fnRef = useRef(fn);
  const doneRef = useRef(done);
  fnRef.current = fn;
  doneRef.current = done;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const result = await fnRef.current();
        if (stopped || doneRef.current(result)) return;
      } catch {
        // keep polling through a transient error
      }
      if (!stopped) timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, intervalMs]);
}
