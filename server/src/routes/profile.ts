import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";
import { nonEmptyString, jsonError } from "../util.js";

export const profileRouter = Router();

interface UserRow {
  id: number;
  name: string;
  employer: string;
  insurance_plan: string;
  family_members: string;
}

const getUser = () =>
  db.prepare("SELECT * FROM users WHERE id = ?").get(DEFAULT_USER_ID) as UserRow;

const toApi = (u: UserRow) => ({
  name: u.name,
  employer: u.employer,
  insurance_plan: u.insurance_plan,
  family_members: JSON.parse(u.family_members) as string[],
});

profileRouter.get("/", (_req, res) => {
  res.json(toApi(getUser()));
});

// PUT is a validated full replacement: omitted collection fields are reset
// to defaults, mirroring standard PUT semantics. Employer/plan must exist in
// the seeded rule data so usage and rules stay consistent.
profileRouter.put("/", (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = nonEmptyString(body.name, 100);
  const employer = nonEmptyString(body.employer, 100);
  const insurance_plan = nonEmptyString(body.insurance_plan, 100);
  if (!name || !employer || !insurance_plan) {
    jsonError(res, "name, employer and insurance_plan are required (PUT replaces the full profile)", 400);
    return;
  }

  const employerKnown =
    (db.prepare("SELECT COUNT(*) AS n FROM benefits WHERE employer = ?").get(employer) as { n: number }).n > 0;
  const planKnown =
    (db.prepare("SELECT COUNT(*) AS n FROM insurance WHERE plan = ?").get(insurance_plan) as { n: number }).n > 0;
  if (!employerKnown) {
    jsonError(res, `employer "${employer}" has no seeded benefit rules`, 400);
    return;
  }
  if (!planKnown) {
    jsonError(res, `insurance plan "${insurance_plan}" has no seeded coverage rules`, 400);
    return;
  }

  const family = Array.isArray(body.family_members)
    ? (body.family_members.filter((f): f is string => typeof f === "string" && f.trim() !== "" && f.length <= 100).map((f) => f.trim()))
    : [];

  db.prepare(
    "UPDATE users SET name = ?, employer = ?, insurance_plan = ?, family_members = ? WHERE id = ?"
  ).run(name, employer, insurance_plan, JSON.stringify(family), DEFAULT_USER_ID);
  res.json(toApi(getUser()));
});
