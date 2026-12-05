# JimatKu

Employees miss benefits they can claim (company perks, insurance, tax relief) because the info is scattered and unclear. JimatKu checks one receipt against all three at once and tells the user what to claim, where, and before which deadline.

## Tech stack (decided)

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React + Vite + TypeScript + Tailwind CSS | Fastest demo loop; runs in any browser for the pitch. |
| Backend | Node.js + Express (TypeScript) | One language across the stack; team can swap roles easily. |
| Database | SQLite (better-sqlite3) for v1 | Zero setup, no accounts. Swap to Supabase/Postgres only if multi-device auth is needed later. |
| Receipt parsing | ILMU AI (`ilmu-mini-v3.3` receipts, `ilmu-v3.1` documents) with offline demo fallback | Reads messy Malaysian receipts and long policy PDFs into structured JSON; saved results keep the demo working without a key. |
| Rules engine | Pure TypeScript + JSON configs | Benefits, insurance, and LHDN relief rules are data (limits, categories, deadlines); the AI never decides money. |

Dropped for v1: Flutter (emulator friction in demos), Firebase/Supabase (setup overhead), separate OCR service (LLM vision does it in one call).

## Core user flow

1. User uploads the company handbook and the insurance policy once; ILMU AI reads them into rules the user can check and edit.
2. User snaps one or many receipts; ILMU AI reads the merchant, date, patient and line items, and matches the patient to a family member.
3. The engine splits each receipt line by line:
   - Insurance first (coverage, limits, co-payment, co-insurance, exclusions)
   - Company benefits cover what is left (limits, eligibility, family or per-person pools)
   - LHDN tax relief applies to what the user paid (pools, sub-limits, relationships)
4. The result shows the money waterfall, each channel's amount, reason, citation and claim deadline, and the estimated tax saved.
5. Dashboard tracks balances, claims (pending, submitted, paid) and reminders before deadlines and the year end.

## Demo scenario

RM480 dental receipt (Aina, working mum: scaling and two fillings):
- Insurance: RM0, not covered. Routine dental is excluded by her plan; only accidental dental is covered.
- Company benefits: RM300.00, claimable. The dental limit is RM300 a year for the whole family, so the limit is used up after this claim. Claim from HR by 15 Jan 2027.
- You pay: RM180.00.
- Tax relief: RM180.00 under medical expenses (dental), about RM34.20 less tax at her 19% rate.

(The earlier draft said "RM180 remaining" after a RM180 claim against a RM300 limit; the correct figure would have been RM120. The demo now uses the RM480 receipt above.)

## v1 scope (rough model)

- [x] Seed data: one employer's handbook, one insurance plan with exclusions, the YA2026 LHDN relief table, and a family of five.
- [x] Receipt upload (`POST /api/receipts/batch`): many photos or PDFs at once, read by ILMU AI into structured line items.
- [x] Rules check: insurance, company and tax per line item, with amounts, reasons, citations, balances and deadlines.
- [x] Dashboard: receipt history, balances per benefit, insured person and relief pool, claims pipeline and reminders.
- [x] Demo assets: 12 example receipts and 5 demo policy documents, with saved readings so the demo works offline.
- [x] Policy pages: upload the handbook and insurance policy, read them with ILMU AI, resolve conflicts, edit and version the rules.

## Data model (sketch)

```
users        (id, name, employer, family_members)
benefits     (employer, category, annual_limit, reset_month)
insurance    (plan, category, covered, exclusion_notes)
relief_rules (category, lhdn_section, limit, eligibility_notes)
receipts     (id, user, merchant, amount, date, category, patient, image)
claims       (receipt, channel[company|insurance|tax], status, amount)
```

## Business model

Free for users; employers pay as an HR perk. Impact metric: RM claimed per user.
