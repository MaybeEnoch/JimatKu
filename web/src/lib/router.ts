/** Tiny hash router: no dependency. Routes look like "#/receipts/12". */
import { useEffect, useState } from "react";

export type AccountsTab = "accounts" | "goals";

/** Sections of the Settings tab, each one a card on the Settings page. */
export const SETTINGS_SECTIONS = [
  "accounts",
  "family",
  "groups",
  "budget",
  "currencies",
  "categories",
  "recurring",
  "instalments",
  "claim-back",
  "statement-import",
  "data",
  "tutorials",
  "whats-new",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/**
 * Five tabs: Home, Accounts, Dashboard (spending review), Tax and Settings.
 * Tax holds the old JimatKu pages: journey, overall (taxOverall) and receipts.
 */
export type Route =
  | { name: "home" }
  | { name: "snap" }
  | { name: "accounts"; tab: AccountsTab }
  | { name: "dashboard" }
  | { name: "taxOverall" }
  | { name: "journey" }
  | { name: "journeyStep"; step: number }
  | { name: "receipts" }
  | { name: "receipt"; id: number }
  | { name: "statement" }
  | { name: "settings"; section: SettingsSection | null }
  | { name: "handbook" }
  | { name: "insurance" }
  | { name: "profile" }
  | { name: "about" }
  | { name: "not_found"; path: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").replace(/\/+$/, "") || "/";
  if (path === "/" || path === "") return { name: "home" };
  const parts = path.split("/").filter(Boolean);
  const [head, second] = parts;
  const n = parts.length;
  if (head === "home" && n === 1) return { name: "home" };
  if (head === "snap" && n === 1) return { name: "snap" };
  if (head === "accounts" && n === 1) return { name: "accounts", tab: "accounts" };
  if (head === "accounts" && second === "goals" && n === 2) return { name: "accounts", tab: "goals" };
  if (head === "dashboard" && n === 1) return { name: "dashboard" };
  if (head === "tax" && n === 1) return { name: "taxOverall" };
  if (head === "journey" && n === 1) return { name: "journey" };
  if (head === "journey" && n === 2 && /^\d+$/.test(second)) return { name: "journeyStep", step: Number(second) };
  if (head === "receipts" && n === 1) return { name: "receipts" };
  if (head === "receipts" && n === 2 && /^\d+$/.test(second)) return { name: "receipt", id: Number(second) };
  if (head === "statement" && n === 1) return { name: "statement" };
  if (head === "settings" && n === 1) return { name: "settings", section: null };
  if (head === "settings" && n === 2 && (SETTINGS_SECTIONS as readonly string[]).includes(second)) {
    return { name: "settings", section: second as SettingsSection };
  }
  if (head === "handbook" && n === 1) return { name: "handbook" };
  if (head === "insurance" && n === 1) return { name: "insurance" };
  if (head === "profile" && n === 1) return { name: "profile" };
  if (head === "about" && n === 1) return { name: "about" };
  return { name: "not_found", path };
}

export function navigate(path: string): void {
  const target = path.startsWith("#") ? path : `#${path}`;
  if (window.location.hash === target) return;
  window.location.hash = target;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
