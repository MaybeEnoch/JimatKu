import { Router } from "express";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { addDays, diffDays, today } from "../lib/dates.js";
import { formatRM } from "../lib/money.js";
import { getReliefTables } from "../config/reliefs.js";
import type { CompanyPolicy } from "../config/policyTypes.js";
import { getActiveVersion } from "../services/policyStore.js";
import { companyBalances, taxBalances } from "../services/balances.js";

export const remindersRouter = Router();

type Severity = "info" | "warning" | "urgent";
interface Reminder {
  id: string;
  type: "claim_deadline" | "benefit_expiring" | "tax_year_end" | "filing" | "needs_review";
  severity: Severity;
  title: string;
  detail: string;
  date: string;
  daysLeft: number;
  action: { label: string; href: string };
}

const SEVERITY_ORDER: Record<Severity, number> = { urgent: 0, warning: 1, info: 2 };
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Reminders built only from stored claims, receipts and the active configs: no hardcoded dates. */
export function buildReminders(): Reminder[] {
  const now = today();
  const out: Reminder[] = [];

  // Pending claims and their deadlines
  const claims = db
    .prepare(
      `SELECT c.id, c.channel, c.benefit_id, c.amount_sen, c.deadline, r.merchant_name, r.id AS receipt_id
         FROM claims c JOIN receipts r ON r.id = c.receipt_id
        WHERE c.user_id = ? AND c.status = 'pending' AND c.deadline IS NOT NULL`
    )
    .all(currentUserId()) as { id: number; channel: string; benefit_id: string | null; amount_sen: number; deadline: string; merchant_name: string | null; receipt_id: number }[];
  for (const c of claims) {
    const days = diffDays(c.deadline, now);
    const severity: Severity = days <= 7 ? "urgent" : days <= 30 ? "warning" : "info";
    const who = c.channel === "company" ? "company" : "insurance";
    out.push({
      id: `claim:${c.id}`,
      type: "claim_deadline",
      severity,
      title: days < 0 ? `Missed: ${formatRM(c.amount_sen)} ${who} claim` : `Submit ${formatRM(c.amount_sen)} ${who} claim by ${fmtDate(c.deadline)}`,
      detail: `${c.merchant_name ?? "Receipt"}${days < 0 ? `, the deadline was ${fmtDate(c.deadline)}` : `, ${days} day${days === 1 ? "" : "s"} left`}`,
      date: c.deadline,
      daysLeft: days,
      action: { label: "Open claims", href: `#/receipts/${c.receipt_id}` },
    });
  }

  // Company benefits with money left whose period ends soon
  const company = getActiveVersion("company")?.config as CompanyPolicy | undefined;
  if (company) {
    const end = company.benefitYear.end;
    const days = diffDays(end, now);
    if (days >= 0 && days <= 60) {
      for (const row of companyBalances()) {
        if (row.remainingSen == null || row.remainingSen <= 0) continue;
        out.push({
          id: `benefit:${row.benefitId}:${row.memberId ?? "pool"}`,
          type: "benefit_expiring",
          severity: days <= 14 ? "warning" : "info",
          title: `${formatRM(row.remainingSen)} of ${row.name} left${row.memberName ? ` for ${row.memberName}` : ""}`,
          detail: `Resets on ${fmtDate(addDays(end, 1))}${company.benefitYear.carryForward ? "" : "; unused balance does not carry forward"}`,
          date: end,
          daysLeft: days,
          action: { label: "See balances", href: "#/dashboard" },
        });
      }
    }
  }

  // Tax: spend-by date and filing dates, from the relief table
  for (const table of getReliefTables()) {
    const ya = table.yearOfAssessment;
    const deadline = String(table.filing.expenseDeadline ?? "");
    if (deadline) {
      const days = diffDays(deadline, now);
      if (days >= 0 && days <= 60) {
        const top = (taxBalances(ya)?.pools ?? [])
          .filter((p) => p.remainingSen > 0)
          .sort((a, b) => b.remainingSen - a.remainingSen)
          .slice(0, 3)
          .map((p) => `${p.name} (${formatRM(p.remainingSen)} left)`);
        out.push({
          id: `tax:${ya}:spend`,
          type: "tax_year_end",
          severity: days <= 14 ? "warning" : "info",
          title: String(table.filing.expenseDeadlineText ?? `Spend by ${fmtDate(deadline)} to count for YA${ya}`),
          detail: `Most room left: ${top.join("; ")}. Estimates only.`,
          date: deadline,
          daysLeft: days,
          action: { label: "See tax relief", href: "#/dashboard" },
        });
      }
    }
    for (const [key, label] of [
      ["eFilingOpens", "e-Filing opens"],
      ["beFormDue", "Form BE due"],
    ] as const) {
      const d = String(table.filing[key] ?? "");
      if (!d) continue;
      const days = diffDays(d, now);
      if (days < 0) continue;
      out.push({
        id: `filing:${ya}:${key}`,
        type: "filing",
        severity: days <= 14 ? "warning" : "info",
        title: `${label} for YA${ya}: ${fmtDate(d)} (expected date)`,
        detail: String(table.filing.note ?? "Check hasil.gov.my for the official dates."),
        date: d,
        daysLeft: days,
        action: { label: "See tax relief", href: "#/dashboard" },
      });
    }
  }

  // Receipts waiting for review
  const review = db
    .prepare("SELECT id, merchant_name, file_name FROM receipts WHERE user_id = ? AND status = 'needs_review' ORDER BY id")
    .all(currentUserId()) as { id: number; merchant_name: string | null; file_name: string | null }[];
  for (const r of review) {
    out.push({
      id: `review:${r.id}`,
      type: "needs_review",
      severity: "warning",
      title: `Check ${r.merchant_name ?? r.file_name ?? "a receipt"}`,
      detail: "This receipt needs your review before it can be checked.",
      date: now,
      daysLeft: 0,
      action: { label: "Review", href: `#/receipts/${r.id}` },
    });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

remindersRouter.get("/", (_req, res) => {
  res.json({ reminders: buildReminders() });
});
