# JimatKu

**Current proposal:** [PROPOSAL.md](PROPOSAL.md) centres on company benefits, insurance and tax relief, supported by the Smart Ledger and tax-preparation tools.

Malaysian employees leave money on the table because the rules are spread across three places: the company handbook, the medical insurance policy and LHDN's tax relief list. JimatKu reads all three for you. Upload your handbook and insurance policy once, then snap your receipts: JimatKu works out what insurance pays, what your company reimburses, what you pay yourself, how much of that is LHDN tax relief, and the deadline for each claim.

**Live demo:** https://jimatku-production.up.railway.app/ (one shared demo account, so don't upload personal documents).

**Headline demo:** a RM480 dental receipt for Aina. Insurance pays RM0 (routine dental is excluded), the company pays RM300 (the family dental limit), Aina pays RM180, and that RM180 is tax relief under medical expenses, about RM34.20 less tax at her 19% rate. Claim from HR by 15 Jan 2027.

## Features

- **Two policy pages, Company handbook and Insurance.** Upload several files at once (PDF or images). ILMU AI reads them into editable rules with citations to the page they came from, flags conflicts between documents (the HR memo that raises optical to RM400 wins over the handbook), and lists anything it could not find. A full manual editor covers every rule. Activating a change creates a new version; older versions stay in the history and can be restored.
- **Batch receipts.** Drop, paste or photograph many receipts at once and watch each one being read. A gallery of 12 example receipts makes the demo work without your own receipts. Low-confidence fields are highlighted for a quick review before checking.
- **Insurance → company → tax engine.** Each receipt is split line by line: insurance first (limits, co-payment, co-insurance, exclusions), then the company covers what is left under its own rules, then LHDN relief applies to what you paid yourself. The three never pay the same ringgit twice.
- **Real YA2026 relief table** with shared pools (for example medical expenses and their sub-limits), relationships (self, spouse, child, parent) and the marginal-rate estimate of tax saved.
- **Four tabs.** **Home** shows one period at a time (a month by default, or a year) with its totals, as Transactions or as Insights: charts filtered by category and account. It has a round + button to scan a receipt or add an expense, income or transfer. **Accounts** holds cash, bank, card, savings, top-up, investment and outstanding-balance accounts with your net assets (what you own minus what you owe), plus savings Goals that reserve money in an account (Add and Withdraw). **Tax** has Journey, Overall and Receipts. **Settings** shows your profile and manages accounts, family, groups, receipts, budgets, currencies, categories, recurring transactions, instalments, claim-back packs, statement import and data export/import. Light and dark themes (sun and moon icon in the header).
- **Tax dashboard and reminders.** Money still to claim, received, and estimated tax saved; balances per benefit, insured person and relief pool; claim deadlines and "spend by 31 Dec" reminders; claims move from pending to submitted to paid.
- **Guided tour and About page.** Opening the Demo profile starts a seven-step tour that lights up one part of the app at a time; replay it from the sidebar or the About page. **About JimatKu** (sidebar, Settings, or "What is JimatKu?" on the first screen) explains the app and its features.

## Run it

Prerequisites: Node.js 20.12 or newer (the server reads `.env` with `process.loadEnvFile`).

```bash
# 1. API server (port 4000)
cd server
cp .env.example .env      # add your ILMU_API_KEY, or leave it out to run offline
npm install
npm run dev

# 2. Web app (port 5173, proxies /api to the server)
cd web
npm install
npm run dev
```

Open http://localhost:5173. The first screen asks **who's using JimatKu**:

- **Try the Demo** opens a ready-made profile (Aina, her family, the Acme handbook and MyHealth Plus policy). It is built from files in this repository, so everyone gets the same demo.
- **Create a profile** starts an empty one: name and date of birth, then the Profile page for employer, start date and income, then your own handbook, policy and receipts.
- The profile button in the header switches profiles; **Delete** on the picker removes a profile and all its data.

Each profile keeps its own receipts, policies, claims and files. Real profiles live only in `server/data/` (gitignored), never in Git. There is no login: anyone who can open the app can open any profile, so keep a real-profile server to yourself.

For a fully loaded demo (about 45 receipts, claims in every state, nine accounts, transactions from January 2025 to today, goals, budgets and a recurring salary), run `npm run seed:demo` in `server/` with the API running. It resets and fills the Demo profile only.

**Works offline.** Without an API key (or with ILMU AI unreachable) the header shows "Offline demo mode" and every example receipt and demo policy file still works: their saved readings are matched by the file's SHA-256, so even a renamed example works. Other files then fail with a clear message and can be entered manually.

## Deploy to Railway

The live demo runs at https://jimatku-production.up.railway.app/. To deploy your own copy,
deploy the repository as one service with **Root Directory `/`**. Railway detects
the root `Dockerfile`, builds the frontend and backend, and runs both on one URL.
Clear any custom build/start command left over from a previous deployment.

Attach a persistent volume at `/data` so receipts and the SQLite database survive
redeploys. The Dockerfile sets the database and upload paths to this directory.
Set `ILMU_API_KEY` in Railway's Variables for real receipt and policy extraction;
without it, only the bundled examples have offline readings. Do not upload `.env`.

The Docker image sets `DEMO_ONLY=1`: the public site seeds only the Demo profile and refuses to
create or delete real profiles, so nobody's real receipts end up on it. Real profiles belong on a
copy you run yourself (leave `DEMO_ONLY` unset).

Set the healthcheck path to `/api/health`, then generate a public domain under
Settings → Networking. Railway supplies `PORT`; the server listens on it.
Database migrations run at startup, after the volume is mounted.

If the link does not open, check the service's deploy logs for the line
`JimatKu server listening on ...`, make sure a public domain is generated, and
remove any custom `PORT` variable so Railway's own value is used. The web app uses
hash routes (`/#/home`), so the server needs no extra page fallback.

The public site is one shared Demo profile: do not upload personal documents there.

## Commands

| Where | Command | What it does |
|---|---|---|
| `server/` | `npm run dev` | API with reload on change (port 4000) |
| `web/` | `npm run dev` | Web app (port 5173) |
| both | `npm run build` | Type-check and build |
| both | `npm test` | Unit and API tests (the server tests never read `server/.env`) |
| `server/` | `npm run reset` | Delete **every** profile and uploaded file, then re-seed the Demo (as profile 1) |
| `server/` | `npm run seed:demo` | Fill the Demo profile with sample data from January 2025 to today (API must be running) |
| `server/` | `npm run smoke` | End-to-end check against the running server; **resets all profiles' data**. Prints `SMOKE OK`. Set `JIMATKU_URL` for another address. |

## Demo

1. **Settings → Company handbook.** Click "Use demo handbook (3 files)", then "Read with ILMU AI". Point at the conflict card: the HR memo raised optical to RM400 and wins over the handbook. Activate.
2. **Settings → Insurance policy.** "Use demo policy (2 files)" → read → activate. Routine dental is excluded; the outpatient rider pays up to RM100 per GP visit with a 20% co-payment at non-panel clinics.
3. **Home → + → Scan a receipt.** "Try example receipts" → pick the **Headline demo** (dental RM480) and three more (GP visit, laptop, kindergarten) → watch the cards fly in and get read.
4. Open the dental receipt ("Who was this for? Aina, matched") → **Looks right, check my benefits**.
5. Show the result: Insurance RM0 (excluded) → Company RM300.00 → You pay RM180.00; tax relief RM180.00, est. saved RM34.20. The citation chips open the exact handbook and policy page.
6. Show the laptop: Flexi pays RM800, lifestyle relief is capped at RM2,500, and the sleeve and warranty are excluded.
7. **Tax → Overall:** reminders (claim deadlines, spend by 31 Dec), balances (the family dental pool is used up), claims → Mark submitted.

The "Reset demo" button in the header (development builds, Demo profile only) restores the Demo's starting state without touching other profiles.

## Repository

| Path | What |
|---|---|
| `server/` | Express + TypeScript API, SQLite (better-sqlite3). See [`docs/AGENT.md`](docs/AGENT.md) for the layout and conventions. |
| `web/` | React 18 + Vite + TypeScript + Tailwind, framer-motion for animation |
| `web/public/examples/` | The 12 example receipts and 5 demo policy documents. **Do not regenerate or re-save them**: the offline results are keyed to their exact bytes (`server/test/examples.integrity.test.ts` checks this). |
| `scripts/smoke.mjs` | End-to-end smoke test |
| `docs/API.md` | Every endpoint, with request and response shapes |
| `docs/DECISIONS.md` | Judgement calls made while building |
| `PROPOSAL.md` | The idea, stack and scope |

## Disclaimer

Tax figures are estimates for planning only, not tax advice. The YA2026 relief table was cross-checked against public Malaysian tax guides; LHDN publishes the official YA2026 rules in early 2027. Check hasil.gov.my before filing.

All companies, insurers, clinics, shops and people in the demo data are fictional.
