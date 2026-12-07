/**
 * A new or reset Demo profile starts with just Aina, her family and the two policies. To make it
 * look lived-in, run the same script as `npm run seed:demo` against this server in the background:
 * it uploads the example receipts, adds claims and fills accounts, transactions, goals and budgets.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";

// server/src/demo or server/dist/demo -> the repository (or image) root, where scripts/ lives.
const script = fileURLToPath(new URL("../../../scripts/seed-demo-data.mjs", import.meta.url));
let running = false;

export function scheduleDemoFill(userId: number): void {
  if (env.NODE_ENV === "test" || process.env.JIMATKU_NO_DEMO_FILL === "1") return;
  if (running || !existsSync(script)) return;
  running = true;
  // Let the response that created the profile go out first.
  setTimeout(() => {
    const child = spawn(process.execPath, [script, `http://127.0.0.1:${env.PORT}`, String(userId)], { stdio: "ignore", windowsHide: true });
    const done = () => {
      running = false;
    };
    child.on("exit", done);
    child.on("error", done);
  }, 500);
}
