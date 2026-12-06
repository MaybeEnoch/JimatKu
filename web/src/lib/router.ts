/** Tiny hash router: no dependency. Routes look like "#/receipts/12". */
import { useEffect, useState } from "react";

export type Route =
  | { name: "snap" }
  | { name: "journey" }
  | { name: "journeyStep"; step: number }
  | { name: "dashboard" }
  | { name: "statement" }
  | { name: "expenses" }
  | { name: "account" }
  | { name: "receipts" }
  | { name: "receipt"; id: number }
  | { name: "handbook" }
  | { name: "insurance" }
  | { name: "profile" }
  | { name: "not_found"; path: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").replace(/\/+$/, "") || "/";
  // Snap is the home tab, as in the team's mobile-first design.
  if (path === "/" || path === "") return { name: "snap" };
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "snap" && parts.length === 1) return { name: "snap" };
  if (parts[0] === "journey" && parts.length === 1) return { name: "journey" };
  if (parts[0] === "journey" && parts.length === 2 && /^\d+$/.test(parts[1])) {
    return { name: "journeyStep", step: Number(parts[1]) };
  }
  if (parts[0] === "dashboard" && parts.length === 1) return { name: "dashboard" };
  if (parts[0] === "statement" && parts.length === 1) return { name: "statement" };
  if (parts[0] === "expenses" && parts.length === 1) return { name: "expenses" };
  if (parts[0] === "account" && parts.length === 1) return { name: "account" };
  if (parts[0] === "receipts" && parts.length === 1) return { name: "receipts" };
  if (parts[0] === "receipts" && parts.length === 2 && /^\d+$/.test(parts[1])) return { name: "receipt", id: Number(parts[1]) };
  if (parts[0] === "handbook" && parts.length === 1) return { name: "handbook" };
  if (parts[0] === "insurance" && parts.length === 1) return { name: "insurance" };
  if (parts[0] === "profile" && parts.length === 1) return { name: "profile" };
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
