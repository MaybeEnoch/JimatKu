/** Spending review for the Dashboard tab: totals, categories, accounts and a trend for a period. */
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest } from "../lib/errors.js";
import { currentUserId } from "../lib/userContext.js";
import { baseCurrency, feedItems, toBase, type FeedItem } from "../finance/ledger.js";
import { parseFeedFilters, totalsOf } from "./transactions.js";

export const reviewRouter = Router();

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (isoDate: string, n: number) => iso(new Date(toDate(isoDate).getTime() + n * DAY));
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY) + 1;

type Bucket = "day" | "week" | "month";

function bucketStart(date: string, bucket: Bucket): string {
  if (bucket === "day") return date;
  if (bucket === "month") return `${date.slice(0, 7)}-01`;
  const d = toDate(date);
  const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -weekday);
}

function nextBucket(start: string, bucket: Bucket): string {
  if (bucket === "day") return addDays(start, 1);
  if (bucket === "week") return addDays(start, 7);
  const d = toDate(start);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
}

const query = z.object({ bucket: z.enum(["day", "week", "month"]).optional() });

// GET /api/review?from=2026-12-01&to=2026-12-31&categories=food&accounts=1,2&bucket=day
reviewRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = currentUserId();
    const base = baseCurrency(userId);
    const f = parseFeedFilters(req.query);
    if (!f.from || !f.to) throw badRequest("range_required", "from and to are required");
    if (f.from > f.to) throw badRequest("bad_range", "from must not be after to");
    const length = daysBetween(f.from, f.to);
    if (length > 3660) throw badRequest("range_too_long", "pick a range of at most 10 years");
    const bucket: Bucket = query.parse(req.query).bucket ?? (length <= 31 ? "day" : length <= 124 ? "week" : "month");

    // Transfers between your own accounts are neither spending nor income.
    const items = feedItems(userId, { ...f, types: f.types?.filter((t) => t !== "transfer") ?? ["expense", "income"] });
    const totals = totalsOf(userId, items);
    const valueOf = (i: FeedItem) => toBase(userId, i.amountSen, i.accountCurrency ?? base, base);

    const sumBy = (type: "expense" | "income", keyOf: (i: FeedItem) => string) => {
      const m = new Map<string, number>();
      for (const i of items) if (i.type === type) m.set(keyOf(i), (m.get(keyOf(i)) ?? 0) + valueOf(i));
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const share = (sen: number, total: number) => (total > 0 ? Math.round((sen / total) * 100) : 0);

    const accountTotals = new Map<string, { id: number | null; name: string; expenseSen: number; incomeSen: number }>();
    for (const i of items) {
      const key = String(i.accountId ?? "none");
      const row = accountTotals.get(key) ?? { id: i.accountId, name: i.accountName ?? "", expenseSen: 0, incomeSen: 0 };
      if (i.type === "expense") row.expenseSen += valueOf(i);
      else row.incomeSen += valueOf(i);
      accountTotals.set(key, row);
    }

    // Zero-filled series so a quiet day still shows on the chart.
    const series = new Map<string, { start: string; expenseSen: number; incomeSen: number }>();
    for (let s = bucketStart(f.from, bucket); s <= f.to; s = nextBucket(s, bucket)) series.set(s, { start: s, expenseSen: 0, incomeSen: 0 });
    for (const i of items) {
      const row = series.get(bucketStart(i.date, bucket));
      if (!row) continue;
      if (i.type === "expense") row.expenseSen += valueOf(i);
      else row.incomeSen += valueOf(i);
    }

    // The period right before, of the same length, for "vs last period".
    const prevTo = addDays(f.from, -1);
    const prevFrom = addDays(prevTo, -(length - 1));
    const prev = totalsOf(userId, feedItems(userId, { ...f, from: prevFrom, to: prevTo, types: ["expense", "income"] }));

    res.json({
      baseCurrency: base,
      from: f.from,
      to: f.to,
      days: length,
      bucket,
      incomeSen: totals.incomeSen,
      expenseSen: totals.expenseSen,
      netSen: totals.netSen,
      count: totals.count,
      avgPerDaySen: Math.round(totals.expenseSen / length),
      previous: { from: prevFrom, to: prevTo, incomeSen: prev.incomeSen, expenseSen: prev.expenseSen },
      expenseByCategory: sumBy("expense", (i) => i.category).map(([category, sen]) => ({ category, sen, sharePercent: share(sen, totals.expenseSen) })),
      incomeByCategory: sumBy("income", (i) => i.category).map(([category, sen]) => ({ category, sen, sharePercent: share(sen, totals.incomeSen) })),
      byAccount: [...accountTotals.values()].sort((a, b) => b.expenseSen - a.expenseSen),
      series: [...series.values()],
      largest: items
        .filter((i) => i.type === "expense")
        .sort((a, b) => valueOf(b) - valueOf(a))
        .slice(0, 5),
    });
  })
);
