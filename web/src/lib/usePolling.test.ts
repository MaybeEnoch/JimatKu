import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePolling } from "./usePolling";

// Keep hook refs and effect dependencies across renders; run cleanup as navigation would.
const hooks = vi.hoisted(() => ({
  refs: [] as { current: unknown }[], cursor: 0,
  deps: undefined as unknown[] | undefined,
  cleanup: undefined as (() => void) | undefined,
}));
vi.mock("react", () => ({
  useRef: (current: unknown) => hooks.refs[hooks.cursor++] ?? (hooks.refs[hooks.cursor - 1] = { current }),
  useEffect: (setup: () => (() => void) | undefined, deps: unknown[]) => {
    if (hooks.deps && deps.every((value, i) => Object.is(value, hooks.deps![i]))) return;
    hooks.cleanup?.();
    hooks.deps = deps;
    hooks.cleanup = setup();
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  hooks.refs = []; hooks.cursor = 0; hooks.deps = undefined; hooks.cleanup = undefined;
});
afterEach(() => { hooks.cleanup?.(); vi.useRealTimers(); });

function render(fn: () => Promise<string>, done: (value: string) => boolean, active = true) {
  hooks.cursor = 0;
  usePolling(fn, done, active);
}

it("keeps polling through frequent elapsed-time renders and uses the latest callbacks", async () => {
  const request = vi.fn().mockResolvedValue("finished");
  const oldCallback = vi.fn(() => true);
  const latestCallback = vi.fn(() => true);
  render(request, oldCallback);
  await vi.advanceTimersByTimeAsync(500);
  render(request, latestCallback); // The policy page updates elapsed time every 500 ms.
  await vi.advanceTimersByTimeAsync(500);
  expect(request).toHaveBeenCalledTimes(1);
  expect(oldCallback).not.toHaveBeenCalled();
  expect(latestCallback).toHaveBeenCalledWith("finished");
  await vi.advanceTimersByTimeAsync(5000);
  expect(request).toHaveBeenCalledTimes(1);
});

it("ignores a late AI response after navigating away and stops further requests", async () => {
  let finish!: (value: string) => void;
  const request = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  const applyResult = vi.fn(() => true);
  render(request, applyResult);
  await vi.advanceTimersByTimeAsync(1000);
  await vi.advanceTimersByTimeAsync(3000);
  expect(request).toHaveBeenCalledTimes(1); // No overlapping polls.
  hooks.cleanup?.(); // Browser Back unmounts the policy page.
  finish("finished");
  await vi.advanceTimersByTimeAsync(5000);
  expect(applyResult).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});
