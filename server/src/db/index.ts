import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { runMigrations } from "./migrations.js";

let instance: Database.Database | null = null;

export function openDatabase(dbPath: string = env.JIMATKU_DB_PATH): Database.Database {
  if (instance) return instance;
  const dir = path.dirname(dbPath);
  if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
  const db = new Database(dbPath);
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    runMigrations(db);
  } catch (err) {
    // A failed open (e.g. a legacy schema) must not leave a half-open singleton behind.
    db.close();
    throw err;
  }
  instance = db;
  return instance;
}

/** Convenience getter for the opened singleton. Throws if openDatabase was never called. */
export function getDb(): Database.Database {
  if (!instance) throw new Error("database not opened; call openDatabase() first");
  return instance;
}

export const db = new Proxy({} as Database.Database, {
  get(_target, prop, receiver) {
    const real = getDb() as unknown as Record<string | symbol, unknown>;
    const value = real[prop];
    return typeof value === "function" ? value.bind(real) : Reflect.get(real, prop, receiver);
  },
});

export function closeDatabase(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}
