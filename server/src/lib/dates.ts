import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "../config/env.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function utcDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function isoUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(date: string, n: number): string {
  const d = utcDate(date);
  d.setUTCDate(d.getUTCDate() + n);
  return isoUtc(d);
}

export function diffDays(a: string, b: string): number {
  return Math.round((utcDate(a).getTime() - utcDate(b).getTime()) / 86400000);
}

export function minDate(...dates: string[]): string {
  return [...dates].sort()[0];
}

/** Inclusive range check. */
export function isWithin(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

/** Whole years between dob and date. */
export function ageOn(dob: string, date: string): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [y, m, d] = date.split("-").map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

const asOf = new AsyncLocalStorage<string>();

/** Run `fn` as if today were `date`: the Demo profile's history goes through the normal claim rules on the day it happened. */
export function runAsOf<T>(date: string, fn: () => T): T {
  return asOf.run(date, fn);
}

/** The time to store on a claim: now, or noon (Kuala Lumpur) on the day given to `runAsOf`. */
export function nowIso(): string {
  const date = asOf.getStore();
  return date ? `${date}T04:00:00.000Z` : new Date().toISOString();
}

/** Today in Asia/Kuala_Lumpur, the day given to `runAsOf`, or env.JIMATKU_TODAY when set. */
export function today(): string {
  const date = asOf.getStore();
  if (date) return date;
  if (env.JIMATKU_TODAY) return env.JIMATKU_TODAY;
  // UTC+8: shift the UTC timestamp 8 hours forward and take the date part
  const shifted = new Date(Date.now() + 8 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}
