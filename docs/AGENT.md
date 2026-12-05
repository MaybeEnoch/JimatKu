# AGENT.md — JimatKu contributor guide

Read this before touching the repo. It applies to human teammates and AI coding agents alike.

## What this project is

JimatKu is a hackathon web app: an employee snaps one medical/dental receipt, and we check it against three things at once — company benefits, insurance plan coverage, and LHDN tax relief — then show what to claim, where, and before which deadline. Full idea and stack rationale: [`PROPOSAL.md`](../PROPOSAL.md).

Demo scenario to protect at all times: on a fresh database, the one-click RM450 dental receipt (scaling RM180 + filling RM270, `dental-receipt-v2.png`) returns **company: claimable RM300 (RM0 left), insurance: not covered (routine dental excluded), tax: eligible RM150, out of pocket RM150**. The split demo (`dental-whitening-receipt.png`) then gives company RM0, tax RM180 on the scaling, nothing on the whitening. The RM180 `dental-receipt.png` stays as the one-line receipt the regression tests use. Demo images come from `scripts/make-demo-receipt.mjs` and must match the fixtures in `server/src/parsers/mockParser.ts`.

## DEMO POLICY ASSUMPTIONS (not verified facts)

These are simplified demo defaults. Verify before treating any of them as policy:

1. **Company-first allocation:** reimbursement channels fill company → insurance and never total more than the receipt amount.
2. **Tax relief on what the user paid:** the claim waterfall runs company → insurance → tax, and tax relief only counts the amount left after reimbursements. This assumes reimbursed amounts don't qualify for LHDN relief; confirm against LHDN wording.
3. **Relief limits:** seeded values (RM9,000 shared medical/dental/vaccination pool with a RM1,000 dental sub-limit inside it, RM2,750 optical, RM1,000 wellness) are simplified. Medical, dental and vaccination share one Section 45(3)(a) pool.
4. **Period = calendar year:** seeded benefits reset in January; a 2025 receipt does not consume 2026 allocations.
5. **Reminders:** the year-end date is a *benefit expiry* estimate, not a verified LHDN filing deadline.
6. **`out_of_pocket` is an estimate** while reimbursements are pending; it becomes firm once claims are submitted/paid.
7. **Tax relief is not money received.** It reduces assessed tax; the RM claimed-per-user impact metric must count only reimbursed amounts.

## Repository layout

```
server/   Express + TypeScript API (better-sqlite3, port 4000)
  src/
    db/         schema, connection, seed data
    rules/      pure functions: company / insurance / tax checks
    parsers/    ReceiptParser interface + mock + LLM implementations
    routes/     one file per resource (profile, receipts, claims, ...)
    services/   check.ts: transactional three-channel check engine
    util.ts     money (sen), validation helpers, usage computation
  test/         vitest regression suite (disposable DB per test)
web/       React + Vite + TypeScript + Tailwind (port 5173, proxies /api)
docs/      this file
```

## Commands

| What | Where | Command |
|---|---|---|
| Run API (watch mode) | `server/` | `npm run dev` |
| Run web dev server | `web/` | `npm run dev` |
| Typecheck + build API | `server/` | `npm run build` |
| Typecheck + build web | `web/` | `npm run build` |
| Run regression tests | `server/` | `npm test` |
| Reset DB to seed state | `server/` | `npm run seed:reset` (stop the API first) |

Both dev servers must be running for the app to work (Vite proxies `/api` to `localhost:4000`).

## Conventions

- **TypeScript everywhere, strict mode.** Validate untrusted input at the boundary (`util.ts` helpers), narrow immediately.
- **Money is integer sen in storage and all computation** (`*_sen` columns). Convert to RM only at the API boundary (`senToRm`) and back on input (`rmToSen` — strict: numbers or 2-decimal numeric strings only; booleans/arrays/sub-sen values are rejected). Never use floating-point arithmetic on money.
- **Rules are data, not code.** Benefit limits, insurance exclusions, and LHDN relief rules live in `seed.ts`. Rules are period-scoped (`period` column) — company, insurance, and tax usage all filter by period. Insurance rules carry a `period` too.
- **Rules functions are pure.** `server/src/rules/` takes (receipt-like, rules, group usage) and returns result objects; no DB access. `services/check.ts` does DB reads/writes and is the only place rules are applied.
- **Receipts have line items** (`receipt_items`, schema v4; every receipt has at least one). The check runs the waterfall once per category group, in order of first appearance; tax relief taken by an earlier group counts against a later group in the same shared pool. `cosmetic` and `other` match no rule, so they never get money back.
- **Claims have one active row per receipt/channel/category** (partial unique index `idx_claims_active_category`). Rechecks update pending rows in place; submitted/paid rows are immutable history. Rejected rows go inactive (`is_active = 0`). Status transitions are enforced in `types.ts` (`CLAIM_TRANSITIONS`): pending → submitted/rejected, submitted → paid/rejected, rejected → pending, paid → nothing. Inactive (superseded/rejected) rows can never be mutated — `PATCH /api/claims/:id` rejects them with 409. Submitting a pending claim validates that it isn't obsolete (amount within the current receipt, no newer active row for the channel and category).
- **Committed-aware allocation:** a recheck treats submitted/paid reimbursement claims for the receipt as immutable commitments and only re-allocates the residual expense; the recorded reimbursement total for a receipt can never exceed its amount (asserted in the same transaction as the write).
- **`out_of_pocket_is_estimate` is derived from actual claim statuses:** true while any reimbursement claim on the receipt is pending, including a zero remainder; false once none are pending.
- **Saved result cards are invalidated atomically with pending claims** on any eligibility-sensitive receipt edit (amount/category/date/patient). History never shows stale results as current.
- **Schema versioning:** `initSchema()` archives a detected v1 (pre-sen) database to `<db>-v1-backup.sqlite` (tables renamed `*_v1`) and starts fresh rather than crashing. `SCHEMA_VERSION` is recorded in `schema_meta`. The reset script runs `initSchema()` first, so it works on fresh and old databases alike; stop the API before resetting.
- **No auth in v1.** A single seeded user; `DEFAULT_USER_ID` scopes every query. Claims and reminders queries filter by user too.
- **Receipt parsing is pluggable** behind `ReceiptParser` in `server/src/parsers/`. The mock is keyed to filenames in `web/public/demo/` and *throws* on unknown files (no fabricated data). `LlmReceiptParser` sends real image bytes (base64 data URL) with a timeout when `RECEIPT_AI_API_KEY`, `RECEIPT_AI_URL`, `RECEIPT_AI_MODEL` are set — the exact provider request format still needs verification. Parsed output goes through `validateParsed` (real calendar dates via the shared `isValidIsoDate`, strict number types, known categories).
- **Upload hygiene:** 5 MB limit, image mimetype filter, the whole upload operation is wrapped so DB/conversion failures also clean the file and return JSON (Express 4 doesn't catch rejected async callbacks), uploaded files removed on failure/deletion, `image_path` never exposed (only an opaque `image_id`). Test uploads go to `JIMATKU_UPLOAD_DIR` when set.
- **Frontend review flow:** checking always saves dirty corrections first (invalid edits error visibly, never silently dropped); corrections clear the stale result card and refresh dashboard data.
- **Commit discipline.** One layer per commit, message says what the commit adds. `npm test` must pass before committing server changes. Pushing to GitHub is done by the repo owner, not by agents.

## API surface (v1 contract)

All bodies and responses are JSON; money is RM with decimals where cents exist. Errors are `{"error": string}` with 400 (validation), 404 (not found), 409 (state conflict — e.g. editing a receipt with submitted claims, illegal claim transition), 422 (receipt unreadable).

```
GET    /api/health                        {"status":"ok"}
GET    /api/profile                       {name, employer, insurance_plan, family_members[]}
PUT    /api/profile                       full replacement; employer/plan validated against seed
GET    /api/benefits                      {company, insurance, tax} rule sets for the current period
POST   /api/receipts                      multipart: image + patient (must be a profile member).
                                        201 → receipt; NOT auto-checked. 422 if unreadable.
GET    /api/receipts                      receipt list (image_id, not paths)
GET    /api/receipts/:id                  receipt + items[] + warnings[] + claims[] + saved check
GET    /api/receipts/:id/image            the receipt photo
PUT    /api/receipts/:id/items            replace all line items {items:[{description, amount,
                                        category}]}; blocked after submit (409); invalidates
                                        pending claims + the saved check
PATCH  /api/receipts/:id                  strict validation; eligibility-sensitive edits
                                        (amount/category/date/patient) blocked after submit (409)
                                        and invalidate pending claims + the saved check.
                                        Multi-line receipts: category 409 (edit items);
                                        amount corrects only the printed total
DELETE /api/receipts/:id                  blocked (409) if submitted/paid claims exist
POST   /api/receipts/:id/check            runs rules transactionally (committed-aware),
                                        upserts claims, saves result card; idempotent.
                                        groups[] = one result set per category;
                                        results[] = per-channel totals across groups
GET    /api/claims                        active claims (all statuses); ?history=1 adds
                                        rejected/superseded rows with is_active metadata
PATCH  /api/claims/:id                    enforced lifecycle; inactive rows always 409
GET    /api/balances                      period-scoped (company/insurance/tax); tax rows
                                        are shared GROUPS ({categories[], group, ...})
GET    /api/reminders                     period-filtered; includes unused-benefit reminders;
                                        dates are benefit expiry, not verified deadlines
```

Result shape per channel:

```json
{ "channel": "company", "status": "claimable", "amount": 180,
  "remaining": 120, "reason": "dental RM300/yr", "deadline": "2026-12-31" }
```

`status` values: `claimable | not_covered | eligible | not_eligible | limit_reached`.

Check response: `{receipt_id, out_of_pocket, out_of_pocket_is_estimate, results[]}`.

## Demo runbook (60 seconds)

1. `server/ npm run dev`, `web/ npm run dev`, open `http://localhost:5173`.
2. Stop the server, run `npm run seed:reset` in `server/`, restart (the demo needs an unused dental allowance).
3. On the Snap tab click **Use demo receipt (RM450 dental)**, tag it for "Aina Rahman".
4. Click **Read my receipt** — the review step shows the extracted fields and two line items; correct if needed.
5. Click **Check my benefits** — result card: company RM300, insurance not covered, tax relief RM150, out-of-pocket RM150 (estimate).
6. Switch to the Dashboard tab: shared tax group bar, pending claims, reminder banners, and clicking a history row reopens its saved result card.

## Known non-goals in v1

Login/auth, HR admin endpoints, cashless claims (no receipt), complete real-world LHDN rule coverage, verified filing deadlines, file export, production deploy, DB migration to a hosted service. Don't build these without a separate request.

## Verification notes

The LLM parser's request format (base64 data URL in an OpenAI-style `image_url` part) has not been tested against a live provider. Verify with real docs before the pitch if you plan to demo live AI parsing; otherwise demo with the mock.
