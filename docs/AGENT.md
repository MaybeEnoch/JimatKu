# AGENT.md: JimatKu contributor guide

Read this before changing the repo. It applies to teammates and coding agents alike.

## What this project is

JimatKu checks Malaysian receipts against three sources at once: the employee's medical insurance, the company handbook and LHDN tax relief. The user uploads the handbook and the insurance policy (ILMU AI reads them into editable rules), then snaps receipts; a deterministic engine splits each receipt between insurance, the company and the user, works out the tax relief, and tracks claims and deadlines. The idea and stack: [`PROPOSAL.md`](../PROPOSAL.md). Endpoints: [`API.md`](API.md). Judgement calls: [`DECISIONS.md`](DECISIONS.md).

Demo to protect at all times: the RM480 dental receipt for Aina gives **insurance RM0 (routine dental excluded), company RM300.00, you pay RM180.00, tax relief RM180.00, est. saved RM34.20, company claim by 15 Jan 2027**. `npm run smoke` checks it together with the other 11 examples.

## Repository layout

```
server/   Express 4 + TypeScript (strict, ESM) + better-sqlite3 + zod, port 4000
  src/
    config/    env, policy types and zod schemas, editor catalog, relief tables
      defaults/  demo handbook and policy configs, LHDN YA2026 relief table,
                 example-receipts.json and demo-documents.json (offline results)
    db/        connection, migrations, seed (Aina's family, Acme handbook, MyHealth Plus)
    ai/        ILMU client, receipt and policy extraction, prompts, normalisation
    engine/    pure rules: insurance.ts, company.ts, tax.ts, allocate.ts, runCheck.ts
    ledger/    usage snapshot: what each pool has used so far, from saved claims
    finance/   the money ledger: account balances, net assets, the Home feed, defaults, recurring and instalment catch-up
    services/  database work around the engine: checkReceipt, receipts, balances, policyStore
    domain/    small shared logic (matching a printed name to a family member)
    routes/    one file per resource; validate with zod, call services, return JSON
    lib/       errors, money, dates, file storage
    scripts/   reset
  test/      vitest + supertest; temp database per file, never reads server/.env
web/      React 18 + Vite + TypeScript + Tailwind + framer-motion, port 5173
  src/
    api/       typed client and the types mirrored from the server
    lib/       hash router, formatting, app state, polling, waterfall split
    components/ UI kit, dropzone, examples gallery, result view, policy editor
    pages/     Home, Accounts (and Goals), Dashboard (spending review), Settings (+ pages/settings/*), Snap, Receipt, Receipts, Journey, TaxOverall, Profile, Policy (handbook and insurance)
  public/examples/  example receipts and demo policy files (never regenerate: hashed)
scripts/  smoke.mjs (end-to-end check)
docs/     this file, API.md, DECISIONS.md
```

## Profiles

Every row is owned by a profile (`users.id`). Code never hard-codes the user: it calls `currentUserId()` from `server/src/lib/userContext.ts`, which reads an `AsyncLocalStorage` set per request by `profileContext` (`routes/profiles.ts`) from the `X-Profile-Id` header or the `jimatku_profile` cookie, and falls back to profile 1 when neither is present (tests, scripts). Work that outlives the request (the receipt extraction queue) carries the profile with it via `runAsUser`; multer re-enters it after the upload (`lib/files.ts`). `DEMO_ONLY=1` seeds only the Demo and blocks creating or deleting real profiles.

## Commands

| What | Where | Command |
|---|---|---|
| API with reload | `server/` | `npm run dev` |
| Web dev server | `web/` | `npm run dev` |
| Type-check and build | both | `npm run build` |
| Tests | both | `npm test` |
| Reset ALL data and uploads, re-seed the Demo as profile 1 | `server/` | `npm run reset` (or `POST /api/dev/reset`) |
| Fill the Demo profile with a full year of data | `server/` | `npm run seed:demo` |
| End-to-end check (resets data) | `server/` | `npm run smoke` (`JIMATKU_URL` to point elsewhere) |

The web dev server proxies `/api` to `http://localhost:4000`; set `JIMATKU_API_URL` to use another API address.

## Conventions

- **Money is integer sen everywhere.** Database columns are `INTEGER`, engine maths is integer, API fields end in `Sen`. Only the web app formats `RM1,234.50`. Percentages use integer maths with round half up. Splits across line items use the largest-remainder method so the sen always add up.
- **AI never decides money.** ILMU AI extracts facts: receipt fields, line items with expense types and flags, policy values with citations. Pure TypeScript rule functions compute every amount.
- **Rules are data.** Every limit, co-payment, deadline and relief amount comes from the stored handbook config, insurance config or relief table. Nothing is hardcoded in a rule function or route.
- **Never silently guess.** A missing date, unknown patient, low-confidence item or unclear diagnosis puts the receipt in `needs_review`; a missing policy value stays missing and shows as a field to fill in. Unknown categories are never defaulted to "medical", missing amounts never to 0.
- **Engine functions are pure.** `runCheck(input)` gets the receipt, member, configs, relief table, profile, today and a usage snapshot, and returns the result plus the claims and relief records to save. Database reads and the save (one immediate transaction) live in `services/checkReceipt.ts`.
- **Single user, no login.** `DEFAULT_USER_ID = 1`; every query filters by it.
- **Secrets.** The ILMU key lives only in `server/.env` (gitignored). Never log it, send it to the browser or commit it. Tests never read `server/.env`.
- **No file-system paths in responses.** Files are served by id from `/api/files/:id`.
- **Fictional data only.** Acme Sdn Bhd, MyHealth Plus, the clinics and the family are invented.
- **Tax output is an estimate** and always carries the disclaimer from the relief table.

## ILMU client rules

- `ai/ilmuClient.ts` calls the OpenAI-compatible API with `fetch`: `ilmu-mini-v3.3` for receipts, `ilmu-v3.1` for policy documents (PDFs and images as attachments).
- Replies must be JSON matching a zod schema; on invalid JSON or a schema failure the client retries once with a corrective message. HTTP 429, 500 and 503 get up to 2 backoff retries (honouring `Retry-After`); other errors are not retried. Error codes are read from the JSON body, falling back to the `x-ilmu-error-code` header.
- Receipts are read 3 at a time in the background; policy extraction runs as a job with stages and a 5-minute ceiling.
- **Offline fallback** (`DEMO_FALLBACK=1`): when the AI is not configured or fails, a file whose SHA-256 matches an entry in `example-receipts.json` or `demo-documents.json` gets the saved reading and an "Offline demo result" warning. Anything else fails with a clear message and can be entered manually.

## Engine order and the line-item ledger

1. **Insurance** (when the config says `insurance_first`): each line item is matched to a policy benefit by expense type; limits per visit, per day or per year, co-payment, co-insurance with its annual cap, exclusions and waiting periods apply. Hospital bills collapse into one hospitalisation claim per receipt.
2. **Company** covers what is left on each line under the handbook: eligibility, covered persons, frequency rules, per-visit and annual limits, family or per-person pools, and the claim deadline.
3. **You pay** the remainder; **tax relief** applies to that amount under the matching relief item, within its pool and sub-limits, for the right relationship. Tax saved is the relief times the marginal rate.

With `coordination: "company_first"` in the handbook the company goes first and insurance covers what is left (`server/test/engine.coordination.test.ts` covers it with receipt 02).

Each line item keeps a ledger of who paid what, so the three channels never pay the same ringgit twice and `insurance + company + you = total`. Receipts checked together run in receipt-date order so earlier receipts use shared limits first.

## Claim and relief state machines

- Claims: `pending → submitted → paid`; `pending → cancelled`; `submitted → rejected → pending` (re-opening re-checks the receipt). Submitted and paid claims are locked: re-checks never change them and edits to the receipt are refused.
- Relief records: `planned → kept → filed`, any of them `→ cancelled`.
- A re-check updates pending claims in place (same id) and cancels claims no longer produced.

## Adding things

- **A new company benefit type:** add the category or expense types to `config/policyTypes.ts` (and the web mirror in `web/src/api/policyTypes.ts`), the schema in `config/policySchemas.ts`, the editor fields in `config/policyCatalog.ts`, and any new rule in `engine/company.ts` with a test. Limits stay in the config.
- **A new relief year:** add `config/defaults/lhdn-reliefs-ya2027.json` with the same shape and load it in `loadReliefTables()` in `config/reliefs.ts`; `getReliefTable(ya)` then serves it and receipts dated 2027 use it.
- **A new example receipt:** add the file under `web/public/examples/receipts/` and an entry with its SHA-256, saved extraction and expected result to `example-receipts.json`; the integrity test and the smoke test pick it up.

## Not in scope

No login (profiles are a picker, not accounts, so anyone can open any profile), no production deployment beyond the Demo-only Railway image, no real LHDN e-Filing, no HR admin side. Tax figures are estimates.
