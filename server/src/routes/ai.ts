import { Router } from "express";
import { aiConfigured, env } from "../config/env.js";
import { asyncHandler } from "../lib/asyncHandler.js";

export const aiRouter = Router();

interface Reachability {
  reachable: boolean;
  availableModels: string[];
  checkedAt: number;
}

let cache: Reachability | null = null;
const CACHE_MS = 5 * 60 * 1000;

async function checkReachable(): Promise<Reachability> {
  if (cache && Date.now() - cache.checkedAt < CACHE_MS) return cache;
  let reachable = false;
  let availableModels: string[] = [];
  if (aiConfigured) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${env.ILMU_BASE_URL}/models`, {
        headers: { Authorization: `Bearer ${env.ILMU_API_KEY}` },
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { id?: string }[] };
        availableModels = (json.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));
        reachable = true;
      }
    } catch {
      // unreachable; fall through with reachable:false
    } finally {
      clearTimeout(timer);
    }
  }
  cache = { reachable, availableModels, checkedAt: Date.now() };
  return cache;
}

// GET /api/ai/status — never throws.
aiRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const { reachable, availableModels } = await checkReachable();
    res.json({
      configured: aiConfigured,
      baseUrl: env.ILMU_BASE_URL,
      receiptModel: env.ILMU_RECEIPT_MODEL,
      docModel: env.ILMU_DOC_MODEL,
      reachable,
      availableModels,
      fallbackEnabled: env.DEMO_FALLBACK,
    });
  })
);
