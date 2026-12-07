/** Where the guided tour goes. It runs on the Demo profile only and never changes any data. */
import { api } from "../api/client";

export interface TourStep {
  id: string;
  /** null: the RM480 dental receipt, looked up while the tour runs. */
  path: string | null;
  /** `data-tour` value of the element to light up. */
  target: string;
}

const SEEN_KEY = "jimatku.tourSeen";
export const START_TOUR = "jimatku:start-tour";
export const startTour = () => window.dispatchEvent(new Event(START_TOUR));

/** Unseen means the tour opens by itself on Home. Picking the Demo profile marks it unseen. */
export function tourSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // Storage is blocked: do not open the tour on every load.
  }
}

export function setTourSeen(seen: boolean): void {
  try {
    if (seen) localStorage.setItem(SEEN_KEY, "1");
    else localStorage.removeItem(SEEN_KEY);
  } catch {
    // Storage is blocked: the tour can still be started by hand.
  }
}

export const TOUR_STEPS: TourStep[] = [
  { id: "totals", path: "/home", target: "totals" },
  { id: "add", path: "/home", target: "add" },
  { id: "split", path: null, target: "split" },
  { id: "why", path: null, target: "why" },
  { id: "rules", path: "/settings", target: "rules" },
  { id: "overall", path: "/tax", target: "overall" },
  { id: "journey", path: "/journey", target: "journey" },
];

/** The page of the RM480 dental receipt. A new or reset Demo gets it a few seconds after opening. */
export async function dentalReceiptPath(): Promise<string | null> {
  const { receipts } = await api.receipts({ status: "checked" });
  const dental = receipts.find((r) => r.totalSen === 48000 && /dental/i.test(r.merchantName ?? ""));
  return dental ? `/receipts/${dental.id}` : null;
}
