import { Router, type NextFunction, type Request, type Response } from "express";
import { rmSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { db } from "../db/index.js";
import { seedDemoProfile } from "../db/seed.js";
import { demoFilling, scheduleDemoFill, stopDemoFill } from "../demo/autoFill.js";
import { ensureLedgerDefaults } from "../finance/defaults.js";
import { env } from "../config/env.js";
import { cancelQueuedExtractionsFor } from "../ai/extractReceipt.js";
import { isRealDate, runAsOf, today } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { AppError, conflict, notFound } from "../lib/errors.js";
import { DEFAULT_USER_ID, runAsUser } from "../lib/userContext.js";

/** Cookie the web app sets to say which profile it is acting for (so <img>/<iframe> file URLs work too). */
export const PROFILE_COOKIE = "jimatku_profile";
export const PROFILE_HEADER = "x-profile-id";
/** The sample-data script sends this to add past receipts and claims on the day they happened. Demo profile only. */
export const DEMO_TODAY_HEADER = "x-demo-today";

interface UserRow {
  id: number;
  name: string;
  employer_name: string | null;
  is_demo: number;
  created_at: string;
}

const profileApi = (u: UserRow) => ({
  id: u.id,
  name: u.name,
  employerName: u.employer_name,
  isDemo: u.is_demo === 1,
  createdAt: u.created_at,
});

const listProfiles = () =>
  (db.prepare("SELECT id, name, employer_name, is_demo, created_at FROM users ORDER BY is_demo DESC, id").all() as UserRow[]).map(
    profileApi
  );

function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

const userExists = (id: number) => db.prepare("SELECT 1 FROM users WHERE id = ?").get(id) !== undefined;

const isDemo = (id: number) => db.prepare("SELECT 1 FROM users WHERE id = ? AND is_demo = 1").get(id) !== undefined;

/**
 * Pick the profile for an /api request: the X-Profile-Id header, else the cookie, else
 * the default profile (tests and scripts). A named profile that does not exist is a 404 so
 * the web app can fall back to the picker; with no profile at all, a 409 sends it to onboarding.
 */
export function profileContext(req: Request, _res: Response, next: NextFunction): void {
  // The AI status check does not depend on any profile, and the app asks it before one is chosen.
  if (req.path === "/ai/status") {
    next();
    return;
  }
  const raw = req.header(PROFILE_HEADER) ?? readCookie(req, PROFILE_COOKIE);
  if (raw !== undefined && raw !== "") {
    const id = Number(raw);
    if (!Number.isInteger(id) || id < 1 || !userExists(id)) {
      next(notFound("profile_not_found", "that profile no longer exists"));
      return;
    }
    const asOf = req.header(DEMO_TODAY_HEADER);
    if (asOf && isRealDate(asOf) && asOf <= today() && isDemo(id)) runAsUser(id, () => runAsOf(asOf, next));
    else runAsUser(id, next);
    return;
  }
  if (userExists(DEFAULT_USER_ID)) {
    next();
    return;
  }
  next(conflict("no_profile", "choose or create a profile first"));
}

/** Remove a profile and everything it owns (rows cascade from `users`; stored files go too). */
export function deleteProfile(userId: number): void {
  cancelQueuedExtractionsFor(userId);
  const files = db.prepare("SELECT storage_name FROM files WHERE user_id = ?").all(userId) as { storage_name: string }[];
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  for (const f of files) rmSync(path.join(env.JIMATKU_UPLOAD_DIR, f.storage_name), { force: true });
}

export const profilesRouter = Router();

const demoOnlyGuard = () => {
  if (env.DEMO_ONLY) throw new AppError(403, "profiles_disabled", "this is a public demo: only the Demo profile is available");
};

profilesRouter.get("/", (_req, res) => {
  res.json({ profiles: listProfiles(), demoOnly: env.DEMO_ONLY, demoFilling: demoFilling() });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  dob: z.string().refine(isRealDate, "not a real calendar date"),
  employerName: z.string().trim().min(1).max(200).optional(),
  employmentType: z.enum(["permanent_confirmed", "probation", "contract_12m_plus", "intern_or_short_contract"]).optional(),
  employmentStartDate: z.string().refine(isRealDate, "not a real calendar date").optional(),
  estAnnualChargeableIncomeSen: z.number().int().min(0).optional(),
});

// POST /api/profiles — a new, empty profile (just the person themself as the "self" family member).
profilesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    demoOnlyGuard();
    const body = createSchema.parse(req.body ?? {});
    const create = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO users (name, employer_name, employment_type, employment_start_date, est_annual_chargeable_income_sen)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          body.name,
          body.employerName ?? null,
          body.employmentType ?? "permanent_confirmed",
          body.employmentStartDate ?? null,
          body.estAnnualChargeableIncomeSen ?? 0
        );
      const id = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO family_members (user_id, name, relationship, dob, aliases) VALUES (?, ?, 'self', ?, ?)`
      ).run(id, body.name, body.dob, JSON.stringify([body.name.toUpperCase()]));
      ensureLedgerDefaults(db, id);
      return id;
    });
    const id = create();
    res.status(201).json({ profile: listProfiles().find((p) => p.id === id) });
  })
);

// POST /api/profiles/demo — the Demo profile; created on first use, otherwise returned as is.
profilesRouter.post(
  "/demo",
  asyncHandler(async (_req, res) => {
    const existing = db.prepare("SELECT id FROM users WHERE is_demo = 1 ORDER BY id LIMIT 1").get() as { id: number } | undefined;
    const id = existing?.id ?? seedDemoProfile(db);
    if (!existing) scheduleDemoFill(id);
    res.status(existing ? 200 : 201).json({ profile: listProfiles().find((p) => p.id === id) });
  })
);

// POST /api/profiles/:id/reset — wipe the Demo profile back to its starting state (a new id).
profilesRouter.post(
  "/:id/reset",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT is_demo FROM users WHERE id = ?").get(id) as { is_demo: number } | undefined;
    if (!row) throw notFound("profile_not_found", "profile not found");
    if (row.is_demo !== 1) throw conflict("not_demo", "only the Demo profile can be reset");
    stopDemoFill();
    deleteProfile(id);
    const newId = seedDemoProfile(db, id === DEFAULT_USER_ID ? DEFAULT_USER_ID : undefined);
    if (req.query.fill !== "0") scheduleDemoFill(newId);
    res.json({ profile: listProfiles().find((p) => p.id === newId) });
  })
);

// DELETE /api/profiles/:id — remove a profile and all its data.
profilesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT is_demo FROM users WHERE id = ?").get(id) as { is_demo: number } | undefined;
    if (!row) throw notFound("profile_not_found", "profile not found");
    if (row.is_demo !== 1) demoOnlyGuard();
    else stopDemoFill();
    deleteProfile(id);
    res.status(204).end();
  })
);
