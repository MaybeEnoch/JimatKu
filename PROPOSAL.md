# JimatKu

Employees miss benefits they can claim (company perks, insurance, tax relief) because the info is scattered and unclear. JimatKu checks one receipt against all three at once and tells the user what to claim, where, and before which deadline.

## Tech stack (decided)

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React + Vite + TypeScript + Tailwind CSS | Fastest demo loop; runs in any browser for the pitch. |
| Backend | Node.js + Express (TypeScript) | One language across the stack; team can swap roles easily. |
| Database | SQLite (better-sqlite3) for v1 | Zero setup, no accounts. Swap to Supabase/Postgres only if multi-device auth is needed later. |
| Receipt parsing | Vision-capable LLM (ILMU AI) returning structured JSON | More robust than OCR + regex for messy Malaysian receipts. |
| Rules engine | Plain TypeScript + JSON config | Benefits, insurance, and LHDN relief rules are just data (limits, categories, deadlines). |

Dropped for v1: Flutter (emulator friction in demos), Firebase/Supabase (setup overhead), separate OCR service (LLM vision does it in one call).

## Core user flow

1. User snaps a receipt and tags who the treatment was for (self/family member).
2. Backend parses the receipt into `{merchant, amount, date, category, patient}`.
3. Rules engine checks it against:
   - Company benefits (limits, remaining balance)
   - Insurance plan (coverage and exclusions)
   - LHDN tax relief (category match and limit tracking)
4. Frontend shows a result card per channel: eligible or not, amount, reason, and remaining balance.
5. Dashboard tracks balances and shows reminders before benefit resets and year-end claim deadlines.

## Demo scenario

RM180 dental receipt (Aina, working mum):
- Company benefits: claimable — dental allocation RM300/yr, RM180 remaining after claim.
- Insurance: not covered — routine dental excluded by her plan.
- Tax relief: eligible — counts toward the medical relief limit.

## v1 scope (rough model)

- [ ] Seed data: one employer's benefits, one insurance plan with exclusions, simplified LHDN relief table (JSON/SQLite).
- [ ] `POST /api/receipts`: accepts a photo (or sample image), calls the vision model, returns structured line items.
- [ ] Rules check: runs the parsed receipt against all three sources, returns per-channel results with amounts, reasons, and balances.
- [ ] Dashboard: receipt history, balance bars per benefit/relief, deadline reminder banner.
- [ ] Demo assets: pre-captured RM180 dental receipt image for a reliable live demo.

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
