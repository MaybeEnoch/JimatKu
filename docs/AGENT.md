# AGENT.md — JimatKu contributor guide

Read this before touching the repo. It applies to human teammates and AI coding agents alike.

## What this project is

JimatKu is a hackathon web app: an employee snaps one medical/dental receipt, and we check it against three things at once — company benefits, insurance plan coverage, and LHDN tax relief — then show what to claim, where, and before which deadline. Full idea and stack rationale: [`PROPOSAL.md`](../PROPOSAL.md).

Demo scenario to protect at all times: a RM180 dental receipt returns **company: claimable (RM300/yr limit), insurance: not covered (routine dental excluded), tax: eligible**.

## Repository layout

```
server/   Express + TypeScript API (better-sqlite3, port 4000)
  src/
    db/       schema, connection, seed data
    rules/    pure functions: company / insurance / tax checks
    parsers/  ReceiptParser interface + mock + LLM implementations
    routes/   one file per resource (profile, receipts, claims, ...)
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
| Reset DB to seed state | `server/` | `npm run seed:reset` |

Both dev servers must be running for the app to work (Vite proxies `/api` to `localhost:4000`).

## Conventions

- **TypeScript everywhere, strict mode.** No plain JS, no `any` unless parsing untrusted input — then validate and narrow immediately.
- **Rules are data, not code.** Benefit limits, insurance exclusions, and LHDN relief rules live in the seed data (`server/src/db/seed.ts`), not hardcoded in check functions. To change what's covered, change data.
- **Rules functions are pure.** `server/src/rules/` functions take (receipt, rules, prior usage) and return a result object; no DB access inside them. Routes do the DB reads.
- **No auth in v1.** A single seeded user; the API uses a `DEFAULT_USER_ID` constant. Adding login is a v2 item — don't sneak it in.
- **Receipt parsing is pluggable.** Everything behind `ReceiptParser` in `server/src/parsers/`. The mock is keyed to filenames in `web/public/demo/`. If `RECEIPT_AI_API_KEY` is set, the LLM parser is used instead. Never call an LLM directly from a route.
- **Money is stored in integer sen (or whole RM)** — decide once in the DB layer and keep the API consistent. Amounts in the API are whole RM.
- **Commit discipline.** One layer per commit, message says what the commit adds. Verify dev servers + the starred endpoints before committing. Pushing to GitHub is done by the repo owner, not by agents.

## API surface

14 endpoints (⭐ = needed for the demo). Full table with request/response shapes: [`PROPOSAL.md`](../PROPOSAL.md).

```
GET    /api/health
GET    /api/profile         ⭐     POST /api/profile (PUT)        ⭐
GET    /api/benefits
POST   /api/receipts        ⭐     GET  /api/receipts             ⭐
GET    /api/receipts/:id    ⭐     PATCH /api/receipts/:id        ⭐
DELETE /api/receipts/:id
POST   /api/receipts/:id/check  ⭐
GET    /api/claims                PATCH /api/claims/:id           ⭐
GET    /api/balances          ⭐   GET  /api/reminders            ⭐
```

Result shape per channel (from the proposal):

```json
{ "channel": "company", "status": "claimable", "amount": 180,
  "remaining": 120, "reason": "Dental RM300/yr", "deadline": "2026-12-31" }
```

`status` values: `claimable | not_covered | eligible | limit_reached`.

## Demo runbook (60 seconds)

1. `server/ npm run dev`, `web/ npm run dev`, open `http://localhost:5173`.
2. (Optional) stop the server, delete `server/data/`, restart — seed data reloads for a clean state.
3. On the Snap tab click **Use demo receipt (RM180 dental)** (or upload `web/public/demo/dental-receipt.png`), tag it for "Aina Rahman".
4. Click **Check my benefits** and show the result card: company claimable, insurance not covered, tax eligible, out-of-pocket RM0.
5. Switch to the Dashboard tab: balance bars dropped, pending claims listed, reminder banners show the year-end deadline.

## Known non-goals in v1

Login/auth, HR admin endpoints, cashless claims (no receipt), real LHDN rule completeness, file export, production deploy. Don't build these.
