import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** server/ folder (works from src/config and dist/config). */
export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Repository root; relative paths in the env are resolved against it, whatever the cwd. */
export const REPO_ROOT = path.resolve(SERVER_ROOT, "..");

const fromRepoRoot = (p: string) => (path.isAbsolute(p) ? p : path.resolve(REPO_ROOT, p));

const EnvSchema = z.object({
  ILMU_API_KEY: z.string().optional(),
  ILMU_BASE_URL: z.string().default("https://api.ilmu.ai/v1"),
  ILMU_RECEIPT_MODEL: z.string().default("ilmu-mini-v3.3"),
  ILMU_DOC_MODEL: z.string().default("ilmu-v3.1"),
  ILMU_TIMEOUT_MS: z.coerce.number().int().positive().default(100000),
  DEMO_FALLBACK: z
    .string()
    .optional()
    .transform((v) => v !== "0"),
  PORT: z.coerce.number().int().default(4000),
  // 1 = public demo server: seeds the Demo profile at start and refuses to create or delete real profiles.
  DEMO_ONLY: z
    .string()
    .optional()
    .transform((v) => v === "1"),
  JIMATKU_DB_PATH: z.string().default("server/data/jimatku.sqlite").transform(fromRepoRoot),
  JIMATKU_UPLOAD_DIR: z.string().default("server/data/uploads").transform(fromRepoRoot),
  JIMATKU_TODAY: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  NODE_ENV: z.string().optional(),
});

// Tests never read server/.env, so a real key cannot leak into a test run.
const envFile = path.join(SERVER_ROOT, ".env");
if (!process.env.VITEST && existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const parsed = EnvSchema.parse(process.env);

export const env = Object.freeze(parsed);
export const aiConfigured = Boolean(env.ILMU_API_KEY);
