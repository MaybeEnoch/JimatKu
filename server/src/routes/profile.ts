import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { currentUserId } from "../lib/userContext.js";
import { getReliefTable, marginalTaxRatePercent } from "../config/reliefs.js";
import { relationshipSchema } from "../config/policySchemas.js";
import { ageOn, isRealDate } from "../lib/dates.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";

export const profileRouter = Router();

interface MemberRow {
  id: number;
  name: string;
  relationship: string;
  dob: string;
  is_disabled: number;
  is_studying: number;
  aliases: string;
  archived: number;
}

const memberApi = (m: MemberRow) => ({
  id: m.id,
  name: m.name,
  relationship: m.relationship,
  dob: m.dob,
  age: ageOn(m.dob, new Date().toISOString().slice(0, 10)),
  isDisabled: m.is_disabled === 1,
  isStudying: m.is_studying === 1,
  aliases: JSON.parse(m.aliases) as string[],
});

const userApi = (u: {
  name: string;
  employer_name: string | null;
  employment_type: string;
  employment_start_date: string | null;
  est_annual_chargeable_income_sen: number;
  tax_resident: number;
  language: string;
  tax_year: number;
  created_at: string;
}) => {
  const table = getReliefTable(2026);
  return {
    name: u.name,
    employerName: u.employer_name,
    employmentType: u.employment_type,
    employmentStartDate: u.employment_start_date,
    estAnnualChargeableIncomeSen: u.est_annual_chargeable_income_sen,
    taxResident: u.tax_resident === 1,
    language: u.language as "en" | "ms" | "zh",
    taxYear: u.tax_year,
    createdAt: u.created_at,
    marginalTaxRatePercent: table ? marginalTaxRatePercent(table, u.est_annual_chargeable_income_sen) : null,
  };
};

const getUser = () =>
  db.prepare("SELECT * FROM users WHERE id = ?").get(currentUserId()) as
    | (Parameters<typeof userApi>[0] & { id: number })
    | undefined;
const listMembers = (includeArchived = false) =>
  db
    .prepare(`SELECT * FROM family_members WHERE user_id = ? ${includeArchived ? "" : "AND archived = 0"} ORDER BY id`)
    .all(currentUserId()) as MemberRow[];

profileRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const user = getUser();
    if (!user) throw notFound("not_found", "user not found");
    res.json({ user: userApi(user), members: listMembers().map(memberApi) });
  })
);

const userPatchSchema = z
  .object({
    name: z.string().min(1).max(120),
    employerName: z.string().min(1).max(200),
    employmentType: z.enum(["permanent_confirmed", "probation", "contract_12m_plus", "intern_or_short_contract"]),
    employmentStartDate: z.string().refine(isRealDate, "not a real calendar date"),
    estAnnualChargeableIncomeSen: z.number().int().min(0),
    taxResident: z.boolean(),
    language: z.enum(["en", "ms", "zh"]),
    taxYear: z.number().int().min(2024).max(2030),
  })
  .partial();

const COLUMN_BY_FIELD: Record<string, string> = {
  name: "name",
  employerName: "employer_name",
  employmentType: "employment_type",
  employmentStartDate: "employment_start_date",
  estAnnualChargeableIncomeSen: "est_annual_chargeable_income_sen",
  taxResident: "tax_resident",
  language: "language",
  taxYear: "tax_year",
};

// PATCH /api/profile — update only provided fields; omitted fields stay unchanged.
profileRouter.patch(
  "/",
  asyncHandler(async (req, res) => {
    const patch = userPatchSchema.parse(req.body ?? {});
    const user = getUser();
    if (!user) throw notFound("not_found", "user not found");
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [field, value] of Object.entries(patch)) {
      const column = COLUMN_BY_FIELD[field];
      if (!column) continue;
      sets.push(`${column} = ?`);
      values.push(column === "tax_resident" ? (value ? 1 : 0) : value);
    }
    if (sets.length > 0) {
      db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...values, currentUserId());
    }
    const updated = getUser()!;
    res.json({ user: userApi(updated), members: listMembers().map(memberApi) });
  })
);

const memberBodySchema = z.object({
  name: z.string().min(1).max(80),
  relationship: relationshipSchema,
  dob: z.string().refine(isRealDate, "not a real calendar date"),
  isDisabled: z.boolean().optional(),
  isStudying: z.boolean().optional(),
  aliases: z.array(z.string().min(1)).optional(),
});

profileRouter.post(
  "/members",
  asyncHandler(async (req, res) => {
    const body = memberBodySchema.parse(req.body ?? {});
    if (body.relationship === "self") {
      const existingSelf = db
        .prepare("SELECT 1 FROM family_members WHERE user_id = ? AND relationship = 'self' AND archived = 0")
        .get(currentUserId());
      if (existingSelf) throw conflict("self_exists", "there is already a self member");
    }
    const info = db
      .prepare(
        `INSERT INTO family_members (user_id, name, relationship, dob, is_disabled, is_studying, aliases)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        currentUserId(),
        body.name,
        body.relationship,
        body.dob,
        body.isDisabled ? 1 : 0,
        body.isStudying ? 1 : 0,
        JSON.stringify(body.aliases ?? [])
      );
    const row = db.prepare("SELECT * FROM family_members WHERE id = ?").get(info.lastInsertRowid) as MemberRow;
    res.status(201).json(memberApi(row));
  })
);

profileRouter.patch(
  "/members/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid member id");
    const row = db
      .prepare("SELECT * FROM family_members WHERE id = ? AND user_id = ? AND archived = 0")
      .get(id, currentUserId()) as MemberRow | undefined;
    if (!row) throw notFound("not_found", "member not found");
    const patch = memberBodySchema.partial().parse(req.body ?? {});
    if (patch.relationship && patch.relationship !== row.relationship && row.relationship === "self") {
      throw conflict("self_immutable", "the self member cannot change relationship");
    }
    const sets: string[] = [];
    const values: unknown[] = [];
    const map: Record<string, unknown> = {
      name: patch.name,
      relationship: patch.relationship,
      dob: patch.dob,
      is_disabled: patch.isDisabled === undefined ? undefined : patch.isDisabled ? 1 : 0,
      is_studying: patch.isStudying === undefined ? undefined : patch.isStudying ? 1 : 0,
      aliases: patch.aliases === undefined ? undefined : JSON.stringify(patch.aliases),
    };
    for (const [column, value] of Object.entries(map)) {
      if (value !== undefined) {
        sets.push(`${column} = ?`);
        values.push(value);
      }
    }
    if (sets.length > 0) {
      db.prepare(`UPDATE family_members SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    }
    const updated = db.prepare("SELECT * FROM family_members WHERE id = ?").get(id) as MemberRow;
    res.json(memberApi(updated));
  })
);

// DELETE /api/profile/members/:id — soft delete; refuse for self or members with submitted/paid claims.
profileRouter.delete(
  "/members/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw badRequest("bad_request", "invalid member id");
    const row = db
      .prepare("SELECT * FROM family_members WHERE id = ? AND user_id = ? AND archived = 0")
      .get(id, currentUserId()) as MemberRow | undefined;
    if (!row) throw notFound("not_found", "member not found");
    if (row.relationship === "self") {
      throw conflict("self_undeletable", "the self member cannot be archived");
    }
    const activeClaim = db
      .prepare(
        "SELECT 1 FROM claims WHERE user_id = ? AND member_id = ? AND status IN ('submitted','paid') LIMIT 1"
      )
      .get(currentUserId(), id);
    if (activeClaim) {
      throw conflict("member_has_claims", "member has submitted or paid claims and cannot be archived");
    }
    db.prepare("UPDATE family_members SET archived = 1 WHERE id = ?").run(id);
    res.json({ status: "ok" });
  })
);
