import { Router } from "express";
import { db } from "../db/index.js";
import { DEFAULT_USER_ID } from "../db/seed.js";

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

profileRouter.put("/", (req, res) => {
  const { name, employer, insurance_plan, family_members } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  const family = Array.isArray(family_members)
    ? family_members.filter((f: unknown): f is string => typeof f === "string" && f.trim() !== "")
    : [];
  db.prepare(
    "UPDATE users SET name = ?, employer = ?, insurance_plan = ?, family_members = ? WHERE id = ?"
  ).run(
    name.trim(),
    typeof employer === "string" ? employer : getUser().employer,
    typeof insurance_plan === "string" ? insurance_plan : getUser().insurance_plan,
    JSON.stringify(family),
    DEFAULT_USER_ID
  );
  res.json(toApi(getUser()));
});
