import { Router } from "express";
import { today } from "../lib/dates.js";
import { companyBalances, insuranceBalances, taxBalances } from "../services/balances.js";

export const balancesRouter = Router();

balancesRouter.get("/", (_req, res) => {
  res.json({
    company: companyBalances(),
    insurance: insuranceBalances(),
    tax: taxBalances(Number(today().slice(0, 4))),
  });
});
