/**
 * Recurring rules and instalment plans turn into ordinary transactions as their dates pass.
 * Nothing runs in the background: whoever reads the ledger first catches it up, and doing it
 * twice changes nothing (each rule remembers the last date it produced).
 */
import { db } from "../db/index.js";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m0: number, d: number) => `${y}-${pad(m0 + 1)}-${pad(d)}`;
const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

export const todayIso = (): string => {
  const d = new Date();
  return iso(d.getFullYear(), d.getMonth(), d.getDate());
};

/** The `n`th occurrence (0 = start) of a rule starting on `start`: same weekday, or same day of month clamped to short months. */
export function occurrence(start: string, frequency: "weekly" | "monthly" | "yearly", n: number): string {
  const [y, m, d] = start.split("-").map(Number);
  if (frequency === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + 7 * n));
    return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  }
  const months = frequency === "monthly" ? n : 12 * n;
  const total = m - 1 + months;
  const yy = y + Math.floor(total / 12);
  const mm = ((total % 12) + 12) % 12;
  return iso(yy, mm, Math.min(d, daysIn(yy, mm)));
}

/** Instalment amounts: equal parts, the last one takes the rounding. */
export function instalmentAmount(totalSen: number, months: number, index: number): number {
  const base = Math.floor(totalSen / months);
  return index === months - 1 ? totalSen - base * (months - 1) : base;
}

const MAX_PER_RUN = 500;

interface Rule {
  id: number;
  type: "expense" | "income" | "transfer";
  amount_sen: number;
  account_id: number;
  to_account_id: number | null;
  category_key: string | null;
  note: string | null;
  frequency: "weekly" | "monthly" | "yearly";
  start_date: string;
  end_date: string | null;
  last_date: string | null;
}

export function materialiseDue(userId: number, today = todayIso()): number {
  let made = 0;
  const rules = db.prepare("SELECT * FROM recurring_rules WHERE user_id = ? AND active = 1 AND start_date <= ?").all(userId, today) as Rule[];
  const plans = db.prepare("SELECT * FROM instalment_plans WHERE user_id = ? AND paid_count < months AND start_date <= ?").all(userId, today) as {
    id: number;
    name: string;
    total_sen: number;
    months: number;
    start_date: string;
    account_id: number;
    category_key: string | null;
    paid_count: number;
  }[];
  if (rules.length === 0 && plans.length === 0) return 0;

  db.transaction(() => {
    const insert = db.prepare(
      `INSERT INTO transactions (user_id, type, date, amount_sen, account_id, to_account_id, category_key, note, recurring_id, instalment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of rules) {
      let last = r.last_date;
      // Find the first occurrence after `last`, then walk forward while it is due.
      for (let n = 0, guard = 0; guard < MAX_PER_RUN + 5000; n++, guard++) {
        const date = occurrence(r.start_date, r.frequency, n);
        if (date > today || (r.end_date && date > r.end_date)) break;
        if (last && date <= last) continue;
        insert.run(userId, r.type, date, r.amount_sen, r.account_id, r.to_account_id, r.category_key, r.note, r.id, null);
        last = date;
        if (++made >= MAX_PER_RUN) break;
      }
      if (last !== r.last_date) db.prepare("UPDATE recurring_rules SET last_date = ? WHERE id = ?").run(last, r.id);
    }
    for (const p of plans) {
      let paid = p.paid_count;
      while (paid < p.months && occurrence(p.start_date, "monthly", paid) <= today && made < MAX_PER_RUN) {
        insert.run(userId, "expense", occurrence(p.start_date, "monthly", paid), instalmentAmount(p.total_sen, p.months, paid), p.account_id, null, p.category_key, `${p.name} (${paid + 1}/${p.months})`, null, p.id);
        paid++;
        made++;
      }
      if (paid !== p.paid_count) db.prepare("UPDATE instalment_plans SET paid_count = ? WHERE id = ?").run(paid, p.id);
    }
  })();
  return made;
}
