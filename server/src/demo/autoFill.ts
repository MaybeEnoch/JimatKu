/**
 * A new or reset Demo profile starts with just Aina, her family and the two policies. To make it
 * look lived-in, run the same script as `npm run seed:demo` against this server in the background:
 * it uploads the example receipts, adds claims and fills accounts, transactions, goals and budgets.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";

// server/src/demo or server/dist/demo -> the repository (or image) root, where scripts/ lives.
const script = fileURLToPath(new URL("../../../scripts/seed-demo-data.mjs", import.meta.url));
/** The fill under way: waiting to start (no child yet) or running. */
let current: { timer: NodeJS.Timeout; child?: ChildProcess } | null = null;

export const demoFilling = (): boolean => current !== null;

/** Stop a fill under way. Call it before wiping the Demo profile, so the old fill cannot write into the new one. */
export function stopDemoFill(): void {
  if (!current) return;
  clearTimeout(current.timer);
  current.child?.kill();
  current = null;
}

export function scheduleDemoFill(userId: number): void {
  if (env.NODE_ENV === "test" || process.env.JIMATKU_NO_DEMO_FILL === "1") return;
  if (!existsSync(script)) return;
  stopDemoFill();
  // Let the response that created the profile go out first.
  const timer = setTimeout(() => {
    const child = spawn(process.execPath, [script, `http://127.0.0.1:${env.PORT}`, String(userId)], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    fill.child = child;
    const done = () => {
      if (current === fill) current = null;
    };
    child.on("exit", done);
    child.on("error", done);
  }, 500);
  const fill: NonNullable<typeof current> = { timer };
  current = fill;
}
