import type Database from "better-sqlite3";

/** Built-in categories every profile starts with. `key` is stable; the name is translated by the web app. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "food",
  "groceries",
  "transport",
  "medical",
  "housing",
  "utilities",
  "telco_internet",
  "shopping",
  "entertainment",
  "education",
  "family",
  "travel",
  "savings",
  "other",
] as const;

export const DEFAULT_INCOME_CATEGORIES = ["salary", "bonus", "freelance", "investment_income", "gift", "refund", "other_income"] as const;

const COLORS: Record<string, string> = {
  food: "#f59e0b",
  groceries: "#84cc16",
  transport: "#0ea5e9",
  medical: "#ef4444",
  housing: "#8b5cf6",
  utilities: "#eab308",
  telco_internet: "#06b6d4",
  shopping: "#ec4899",
  entertainment: "#f97316",
  education: "#6366f1",
  family: "#14b8a6",
  travel: "#22c55e",
  savings: "#10b981",
  other: "#78716c",
  salary: "#10b981",
  bonus: "#34d399",
  freelance: "#2dd4bf",
  investment_income: "#a78bfa",
  gift: "#f472b6",
  refund: "#38bdf8",
  other_income: "#a8a29e",
};

/**
 * Give a profile its built-in categories and a Cash account if it has none yet.
 * Safe to call again: it only fills what is missing (the UNIQUE(user_id, key) keeps categories single).
 */
export function ensureLedgerDefaults(db: Database.Database, userId: number, opts: { cashAccount?: boolean } = {}): void {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO categories (user_id, key, name, kind, builtin, color) VALUES (?, ?, ?, ?, 1, ?)"
  );
  const title = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  for (const key of DEFAULT_EXPENSE_CATEGORIES) insert.run(userId, key, title(key), "expense", COLORS[key] ?? null);
  for (const key of DEFAULT_INCOME_CATEGORIES) insert.run(userId, key, title(key), "income", COLORS[key] ?? null);

  if (opts.cashAccount !== false) {
    const has = db.prepare("SELECT 1 FROM accounts WHERE user_id = ? LIMIT 1").get(userId);
    if (!has) {
      db.prepare("INSERT INTO accounts (user_id, name, type, sort_order) VALUES (?, 'Cash', 'cash', 0)").run(userId);
    }
  }
}
