/**
 * Monthly statement (proposal 6.6): income, spending by category vs last month,
 * claimed / reimbursed / relief used, missing receipts, monthly audit R7 (spending
 * spike vs the user's own 3-month average) and R8 (repeated charge: same merchant +
 * amount twice in a month), and 3 code-generated spending insights. AI may reword
 * these; it never calculates them.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { getTaxFacts } from "../config/taxFacts.js";
import { estimateTax } from "../engine/estimateTax.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest } from "../lib/errors.js";

export const statementsRouter = Router();

interface ReceiptLite {
  id: number;
  receipt_date: string | null;
  merchant_name: string | null;
  total_sen: number;
  spending_category: string | null;
  file_id: string | null;
  status: string;
  current_check_id: number | null;
}

interface ClaimLite {
  receipt_id: number;
  channel: string;
  amount_sen: number;
  status: string;
}

function monthRange(month: string): { from: string; to: string; prevFrom: string; prevTo: string; label: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw badRequest("bad_request", "month must be YYYY-MM");
  const [y, mo] = [Number(m[1]), Number(m[2])];
  if (mo < 1 || mo > 12) throw badRequest("bad_request", "month must be YYYY-MM");
  const from = `${y}-${String(mo).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const to = `${y}-${String(mo).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  // previous month
  const pm = mo === 1 ? 12 : mo - 1;
  const py = mo === 1 ? y - 1 : y;
  const prevFrom = `${py}-${String(pm).padStart(2, "0")}-01`;
  const prevLast = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const prevTo = `${py}-${String(pm).padStart(2, "0")}-${String(prevLast).padStart(2, "0")}`;
  return { from, to, prevFrom, prevTo, label: month };
}

function receiptsBetween(from: string, to: string): ReceiptLite[] {
  return db
    .prepare(
      `SELECT id, receipt_date, merchant_name, total_sen, spending_category, file_id, status, current_check_id
         FROM receipts WHERE user_id = ? AND receipt_date BETWEEN ? AND ? AND status IN ('needs_review','ready','checked')
        ORDER BY receipt_date`
    )
    .all(DEFAULT_USER_ID, from, to) as ReceiptLite[];
}

// GET /api/statements/monthly?m=YYYY-MM
statementsRouter.get(
  "/monthly",
  asyncHandler(async (req, res) => {
    const { m } = z.object({ m: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query);
    const { from, to, prevFrom, prevTo } = monthRange(m);
    const ya = Number(m.slice(0, 4));

    const receipts = receiptsBetween(from, to);
    const prevReceipts = receiptsBetween(prevFrom, prevTo);

    // Income: monthly employment income from the EA record if present (annual / 12).
    const ea = db
      .prepare("SELECT * FROM ea_records WHERE user_id = ? AND ya = ? ORDER BY id DESC LIMIT 1")
      .get(DEFAULT_USER_ID, ya) as
      | {
          gross_salary_sen: number;
          bonus_sen: number;
          allowances_sen: number;
          other_income_sen: number;
          epf_employee_sen: number;
          socso_sen: number;
          eis_sen: number;
          pcb_paid_sen: number;
          zakat_paid_sen: number;
        }
      | undefined;
    const incomeSen = ea ? Math.round((ea.gross_salary_sen + ea.bonus_sen + ea.allowances_sen + ea.other_income_sen) / 12) : 0;

    // Spending by category (+ count of un categorised manual entries).
    const byCategory = new Map<string, number>();
    let totalSpentSen = 0;
    let missingReceipts = 0;
    for (const r of receipts) {
      const cat = r.spending_category ?? "uncategorised";
      byCategory.set(cat, (byCategory.get(cat) ?? 0) + r.total_sen);
      totalSpentSen += r.total_sen;
      if (r.spending_category != null && !r.file_id) missingReceipts += 1;
    }
    const prevByCategory = new Map<string, number>();
    let prevTotal = 0;
    for (const r of prevReceipts) {
      const cat = r.spending_category ?? "uncategorised";
      prevByCategory.set(cat, (prevByCategory.get(cat) ?? 0) + r.total_sen);
      prevTotal += r.total_sen;
    }

    // Claims in this month (company/insurance) and relief usage for the YA.
    const claimRows = db
      .prepare(
        `SELECT c.receipt_id, c.channel, c.amount_sen, c.status FROM claims c
           JOIN receipts r ON r.id = c.receipt_id
          WHERE c.user_id = ? AND r.receipt_date BETWEEN ? AND ?`
      )
      .all(DEFAULT_USER_ID, from, to) as ClaimLite[];
    const claimedSen = claimRows.filter((c) => c.channel === "company" && c.status !== "rejected" && c.status !== "cancelled").reduce((s, c) => s + c.amount_sen, 0);
    const reimbursedSen = claimRows.filter((c) => c.channel === "company" && c.status === "paid").reduce((s, c) => s + c.amount_sen, 0);
    const insuranceSen = claimRows.filter((c) => c.channel === "insurance" && c.status !== "rejected" && c.status !== "cancelled").reduce((s, c) => s + c.amount_sen, 0);
    const reliefUsed = db
      .prepare(
        `SELECT COALESCE(SUM(amount_sen), 0) AS s FROM tax_relief_records
          WHERE user_id = ? AND ya = ? AND status IN ('planned','kept','filed')`
      )
      .get(DEFAULT_USER_ID, ya) as { s: number };

    // ---- Monthly audit: R7 spending spike, R8 repeated charge ----
    const findings: { rule: "R7" | "R8"; severity: "medium" | "low"; category?: string; merchant?: string; values: Record<string, string | number> }[] = [];

    // R7: category this month much higher than the user's own 3-month average.
    const monthOf = (m: string) => m.slice(0, 7);
    const threeMonths = [...receiptsBetween(monthStart(addMonths(m, -1)), monthEnd(addMonths(m, -1))), ...receiptsBetween(monthStart(addMonths(m, -2)), monthEnd(addMonths(m, -2))), ...receiptsBetween(monthStart(addMonths(m, -3)), monthEnd(addMonths(m, -3)))];
    const threeMonthByCategory = new Map<string, { total: number; months: Set<string> }>();
    for (const r of threeMonths) {
      const cat = r.spending_category ?? "uncategorised";
      const cur = threeMonthByCategory.get(cat) ?? { total: 0, months: new Set<string>() };
      cur.total += r.total_sen;
      if (r.receipt_date) cur.months.add(monthOf(r.receipt_date));
      threeMonthByCategory.set(cat, cur);
    }
    for (const [cat, agg] of threeMonthByCategory) {
      if (agg.months.size === 0) continue;
      const avg = agg.total / agg.months.size;
      const thisMonth = byCategory.get(cat) ?? 0;
      if (avg > 5000 && thisMonth > avg * 2) {
        findings.push({ rule: "R7", severity: "medium", category: cat, values: { category: cat, thisMonth, average: Math.round(avg) } });
      }
    }

    // R8: same merchant + amount twice in the month.
    const pairs = new Map<string, number>();
    for (const r of receipts) {
      const key = `${(r.merchant_name ?? "").toLowerCase().trim()}|${r.total_sen}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    for (const [key, count] of pairs) {
      if (count >= 2) {
        const [merchant] = key.split("|");
        findings.push({ rule: "R8", severity: "low", merchant, values: { merchant, count } });
      }
    }

    // ---- 3 code-generated insights (AI may reword, never calculate) ----
    const insights: { key: string; values: Record<string, string | number> }[] = [];
    const topCat = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topCat && totalSpentSen > 0) {
      insights.push({ key: "topCategory", values: { category: topCat[0], share: Math.round((topCat[1] / totalSpentSen) * 100) } });
    }
    if (prevTotal > 0) {
      const change = Math.round(((totalSpentSen - prevTotal) / prevTotal) * 100);
      insights.push({ key: "monthOnChange", values: { change } });
    } else if (totalSpentSen > 0) {
      insights.push({ key: "firstMonth", values: { total: totalSpentSen } });
    }
    if (missingReceipts > 0) {
      insights.push({ key: "missingReceipts", values: { count: missingReceipts } });
    } else if (insights.length < 3 && claimedSen > 0) {
      insights.push({ key: "claimed", values: { amount: claimedSen } });
    }

    // Set-aside-for-tax: latest estimate's monthly share.
    const facts = getTaxFacts();
    let setAsideSen: number | null = null;
    let estimateNote: "balance" | "refund" | null = null;
    if (facts && ea && facts.taxYear === ya) {
      const reliefRecordSen = db
        .prepare(
          `SELECT COALESCE(SUM(amount_sen), 0) AS s FROM tax_relief_records WHERE user_id = ? AND ya = ? AND status IN ('planned','kept','filed')`
        )
        .get(DEFAULT_USER_ID, ya) as { s: number };
      const result = estimateTax(facts, {
        employmentIncomeSen: ea.gross_salary_sen + ea.bonus_sen + ea.allowances_sen + ea.other_income_sen,
        epfSen: ea.epf_employee_sen,
        socsoEisSen: ea.socso_sen + ea.eis_sen,
        lifeInsuranceSen: 0,
        receiptReliefSen: reliefRecordSen.s,
        pcbPaidSen: ea.pcb_paid_sen,
        zakatPaidSen: ea.zakat_paid_sen,
      });
      if (result.outcome === "pay") {
        setAsideSen = Math.ceil(result.amountSen / 12);
        estimateNote = "balance";
      } else if (result.outcome === "refund") {
        estimateNote = "refund";
      }
    }

    res.json({
      month: m,
      incomeSen,
      totalSpentSen,
      netSen: incomeSen - totalSpentSen,
      spendingByCategory: [...byCategory.entries()]
        .map(([category, sen]) => {
          const prev = prevByCategory.get(category) ?? 0;
          return { category, sen, prevSen: prev, changePercent: prev > 0 ? Math.round(((sen - prev) / prev) * 100) : null };
        })
        .sort((a, b) => b.sen - a.sen),
      claimedSen,
      reimbursedSen,
      insuranceSen,
      reliefUsedSen: reliefUsed.s,
      missingReceiptsCount: missingReceipts,
      receiptsCount: receipts.length,
      auditFindings: findings,
      insights: insights.slice(0, 3),
      setAsideSen,
      estimateNote,
      disclaimer: "Estimate only, not tax advice. Check with LHDN.",
    });
  })
);

function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

function monthStart(month: string): string {
  return `${month}-01`;
}

function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(lastDay).padStart(2, "0")}`;
}
