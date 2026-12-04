import { z } from "zod";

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
  JIMATKU_DB_PATH: z.string().default("server/data/jimatku.sqlite"),
  JIMATKU_UPLOAD_DIR: z.string().default("server/data/uploads"),
  JIMATKU_TODAY: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  NODE_ENV: z.string().optional(),
});

try {
  process.loadEnvFile("server/.env");
} catch {
  // missing .env is fine; defaults apply
}

const parsed = EnvSchema.parse(process.env);

export const env = Object.freeze(parsed);
export const aiConfigured = Boolean(env.ILMU_API_KEY);
