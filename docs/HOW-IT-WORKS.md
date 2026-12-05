# How the JimatKu prototype works

A walkthrough of everything in the current prototype (branch `feature/merge`): what the user sees, what happens behind each screen, the demo data, and how to run and test it.

---

## 1. The idea in one minute

Malaysian employees lose money because the rules for a medical or lifestyle expense live in three different places:

1. **Medical insurance** (the policy wording and schedule): what the insurer pays.
2. **The company handbook** (and HR memos): what the employer reimburses.
3. **LHDN tax relief** (YA2026 relief list): what you can deduct from your taxable income for what you paid yourself.

JimatKu reads all three for you. You upload the handbook and the insurance policy **once**, then snap receipts. For every receipt JimatKu tells you:

- how much **insurance** pays,
- how much the **company** reimburses, and the deadline to claim it,
- how much **you pay** yourself,
- how much of that is **LHDN tax relief**, and roughly how much tax that saves you.

**The headline example:** a RM480 dental receipt for Aina.

| Channel | Amount | Why |
|---|---|---|
| Insurance | **RM0** | Routine dental is excluded (Policy Wording Part 4.1); only accidental dental is covered |
| Company | **RM300.00** | Dental is RM300 a year for the whole family; claim from HR by **15 Jan 2027** |
| You pay | **RM180.00** | The part above the company limit |
| Tax relief | **RM180.00** | Dental for self: RM1,000 sub-limit inside the RM10,000 medical relief. Only what you paid yourself counts |
| Est. tax saved | **RM34.20** | RM180 × Aina's 19% marginal rate |

---

## 2. The golden rule: AI reads, code decides

- **ILMU AI only extracts facts**: merchant, date, patient name, line items, expense types, and the values in the policy documents (with the page they came from).
- **Every ringgit is calculated by plain TypeScript rule functions** using the stored rules. The AI never decides an amount.
- Money is stored as **whole sen** (RM480.00 = `48000`) everywhere, so there are no rounding errors.
- **Insurance + company + you pay always equals the receipt total.** The three channels never pay the same ringgit twice (this is tested on all 12 example receipts).
- **Never silently guess.** A missing date, unknown patient, low-confidence field or unclear item puts the receipt in "needs review" instead of being filled in with a default.

---

## 3. What the user sees (the screens)

The web app has a sticky header and a floating bottom navigation bar with four tabs: **Snap, Dashboard, Receipts, Account**. It works on phone and desktop (on desktop the content column is 60% of the screen width). Ling's design system is used throughout (green brand colour, cards, stat tiles, gradient profile card).

### Header
- JimatKu logo and "One receipt, three claims".
- **AI status pill**: "ILMU AI connected" when the key works, or "Offline demo mode" when there is no key or ILMU cannot be reached.
- **Reset demo** button (development builds only): wipes receipts and uploads and restores the starting data.
- Refresh button.

### Snap (home page)
- A greeting, then a **drop zone**: drag in, paste, or photograph **many receipts at once** (images or PDF, up to 20 per batch, 10 MB per file).
- **"Try example receipts"** opens a gallery of the 12 demo receipts, so the demo works without real receipts. The dental one is marked as the headline demo.
- Each uploaded receipt becomes a card that animates while ILMU AI reads it (scanning beam, progress stage). Receipts are read **3 at a time** in the background.
- When reading finishes, each card shows the merchant and total, and whether it is **ready** or **needs review**.
- A sticky action bar lets you check everything that is ready in one go ("confirm all"). Receipts are then checked **in date order**, so earlier receipts use up shared limits first.

### Receipt page
It has two modes.

**Review mode** (before checking):
- The receipt image or PDF next to the fields ILMU read: document type, merchant, date, patient, diagnosis, total and every line item with its expense type.
- **Who was this for?** The printed patient name is matched to a family member (for example "AINA BINTI RAHMAN" → Aina). If the receipt prints no name (the pharmacy example), you pick the person.
- Low-confidence fields are highlighted. Anything missing is listed as a review issue, and the receipt cannot be checked until it is fixed.
- Button: **"Looks right, check my benefits"**.

**Result mode** (after checking):
- **Coverage banner**: "Fully covered!" or "RMx out of pocket", with what is claimable and the tax relief.
- **Money waterfall**: the total split into insurance, company and you.
- **Channel cards** ("Medical card" for insurance, "HR claim" for company): amount, status, the reason in plain words, a **citation chip** that opens the exact page of the handbook or policy, and the claim deadline.
- **Tax card** ("e-Filing YA2026"): relief amount, which relief pool and sub-limit it uses, estimated tax saved, and the disclaimer that tax figures are estimates.
- Next steps, the line-by-line breakdown, and the original receipt with an **Edit** button. Editing a checked receipt cancels its pending claims and sends it back to review.
- Once a claim is **submitted**, the receipt is **locked**: it can no longer be edited or deleted.

### Receipts
A list of every receipt with its status (uploaded, reading, needs review, ready, checked, failed) and, once checked, its split: insurance, company, you pay, relief and tax saved. You can filter it and open any receipt.

### Dashboard
- **Stat tiles**: Left to claim, Received so far, Est. tax saved, Insurance pays, Company pays, Tax relief for the year.
- **Reminders**, built only from data: claim deadlines ("claim dental from HR by 15 Jan 2027"), benefit year ends ("spend by 31 Dec"), the tax year end. The 3 most urgent show first, with "Show N more".
- **Balances**:
  - company: each benefit's limit, pending, submitted, paid and remaining, per family or per person;
  - insurance: each insured person's limits and the co-insurance cap;
  - tax: each relief pool and its sub-limits (for example the medical pool and its dental sub-limit).
- **Claims pipeline**: every claim with **Mark submitted**, **Mark paid**, and **Rejected** (with a reason). A rejected claim frees its limit again and stays visible with its reason.
- **Tax relief records** and **receipt history**.

### Account
- A profile card: Aina's name, employment type and employer.
- Employer, insurance plan, estimated chargeable income and tax bracket.
- **Your benefit rules**: links to the two policy pages, with a summary and version number.
  - **Company handbook**
  - **Insurance policy**
- **Family on this account**, with **Edit profile** (add, edit or archive family members).

### Policy pages (Company handbook / Insurance policy)
This is where the rules come from.

1. **Upload documents**: several PDFs or images at once. The demo buttons load them for you:
   - "Use demo handbook (3 files)": the handbook section 7, the benefits-at-a-glance sheet, and an HR memo.
   - "Use demo policy (2 files)": the policy schedule and the policy wording.
2. **Read with ILMU AI**: runs as a background job with stages and a progress bar.
3. The result is a **draft** of editable rules:
   - every value has a **citation** (document, page and quote);
   - **conflicts** between documents are shown (for example the HR memo raises optical from RM300 to RM400 from 1 Jul 2026, and the newer memo wins);
   - anything the AI could not find is listed as **missing**, never guessed.
4. A **full manual editor** covers every rule: limits, per-visit caps, co-payment, eligibility, covered persons, frequency rules, deadlines.
5. **Activate**: shows exactly what changed compared with the active version, then makes the draft active. Older versions stay in the **history** and can be restored (rollback). Receipts with pending claims can be re-checked against the new rules.

---

## 4. The engine: how one receipt is split

Every receipt is split **line item by line item**, in this order (the default `insurance_first`; the handbook can switch it to `company_first`):

### Step 1: Insurance
For each line, find the policy benefit that matches its expense type, then apply:
- limits per visit, per day or per year (e.g. room and board RM200/day);
- **co-payment** (e.g. 20% at non-panel clinics for the outpatient rider);
- **co-insurance** with its yearly cap (10%, capped at RM3,000 a year);
- **exclusions** (routine dental, optical, screening, vaccination, cosmetic, maternity, supplements, pre-existing conditions and more);
- **waiting periods** (30 days for illness, 120 days for specified illnesses);
- whether the patient is an **insured person** at all.

Hospital bills are combined into one hospitalisation claim per receipt.

### Step 2: Company
The company covers what insurance left, under the handbook:
- eligibility by employment type (probation staff only get outpatient GP and vaccination, interns get nothing, contract staff are pro-rated);
- who is covered (self, spouse, children, parents);
- frequency rules (spectacles once every 2 years for the employee, once a year for children; one screening a year; one laptop a year);
- per-visit and yearly limits, shared **family** pools or **per-person** pools;
- the **claim deadline**: 60 days from the receipt, and 2026 claims must reach HR by **15 Jan 2027**.

### Step 3: You pay and tax relief
- **You pay** = what is left.
- **Tax relief** applies **only to what you paid yourself**, under the matching YA2026 relief item, within its pool and sub-limit, and only for the right relationship (self, spouse, child, parent).
- **Est. tax saved** = relief × your marginal tax rate (19% for Aina, from her estimated chargeable income of RM85,000).

### The ledger
Each line keeps a record of who paid what, so nothing is paid twice. Shared limits (the family dental pool, the medical relief pool) are used up in receipt-date order across all receipts.

### Claims and relief records
- **Company and insurance claims**:
  - pending → submitted → paid;
  - pending → cancelled;
  - submitted → rejected → pending (re-opening re-checks the receipt).
- **Tax relief records**: planned → kept → filed (or cancelled).
- Re-checking updates pending claims in place. Submitted and paid claims never change.

---

## 5. The demo data (all fictional)

### The family
| Name | Relationship | Born |
|---|---|---|
| Aina Rahman (the user) | self | 1992, works at **Acme Sdn Bhd**, permanent, since Apr 2021 |
| Hakim Ismail | spouse | 1990 |
| Danish | son | 2018 |
| Farah | daughter | 2022 |
| Rohani Abdullah | mother | 1960 |

Aina's estimated chargeable income is RM85,000, so her marginal tax rate is 19%.

### Acme Sdn Bhd handbook (2026 benefit year, calendar year, no carry-forward)
| Benefit | Limit |
|---|---|
| Outpatient GP | RM1,500/yr, family (non-panel capped at RM60 per visit) |
| Specialist outpatient | RM1,000/yr, RM250 per visit, family |
| Dental | **RM300/yr, whole family** |
| Optical | RM400/yr per person (raised from RM300 by HR Memo 2026-014) |
| Health screening | RM500/yr per person, once a year |
| Vaccination | RM200/yr per person |
| Mental health | RM600/yr, employee |
| Wellness and fitness | RM600/yr, employee |
| Flexi lifestyle | RM800/yr, employee (one device a year) |
| Childcare subsidy | RM1,800/yr per child (RM150 a month) |
| Family Care (parents) | RM1,000/yr |
| Professional development | RM2,000/yr |
| Maternity, hospitalisation | Through the group insurance policy |

### MyHealth Plus Family Medical Plan (policy year 1 Mar 2026 to 28 Feb 2027)
- **Insured persons:** Aina, Danish and Farah. Rohani is **not** insured.
- **Hospital benefits:** room and board RM200/day, plus ICU, surgery, theatre, anaesthetist, pre- and post-hospital care and day surgery.
- **Co-insurance:** 10%, capped at RM3,000 a year.
- **Outpatient rider:**
  - GP: RM100 per visit;
  - specialist: RM300 per visit;
  - 20% co-payment at non-panel clinics.
- **Accident cover:** emergency accidental outpatient up to RM2,000, accidental dental up to RM1,000.
- **Exclusions:** routine dental, optical, screening, vaccination, cosmetic, maternity, fertility, mental health, supplements, pre-existing conditions.

### LHDN YA2026 relief table
Real relief items with shared pools, sub-limits, relationships and the tax bands. For example:
- **Medical expenses** for self, spouse and child: RM10,000 pool, with sub-limits of RM1,000 each for dental, vaccination and check-ups.
- **Parents' medical**: RM8,000.
- **Lifestyle**: RM2,500.
- **Childcare / kindergarten**: RM3,000.
- **Visit Malaysia 2026** entrance fees: RM1,000.

### The 12 example receipts
These are the expected results with the demo rules, all verified by the smoke test:

| # | Receipt | Insurance | Company | You pay | Tax relief | Est. saved | What it shows |
|---|---|---|---|---|---|---|---|
| 01 | Dental (Aina) RM480 | RM0 | RM300.00 | RM180.00 | RM180.00 | RM34.20 | **Headline**: insurance exclusion, family dental limit, relief on the remainder |
| 02 | GP fever (Danish, non-panel) | RM64.00 | RM16.00 | RM0 | RM0 | RM0 | Insurance first with 20% co-payment, company pays the rest |
| 03 | Spectacles + eye test (Aina) | RM0 | RM400.00 | RM220.00 | RM0 | RM0 | The HR memo overrides the handbook; optical is not an LHDN relief |
| 04 | Health screening (mother) | RM0 | RM1,000.00 | RM250.00 | RM250.00 | RM47.50 | Rohani isn't insured; Family Care pays; parents' relief |
| 05 | HPV vaccine (Aina) | RM0 | RM200.00 | RM450.00 | RM450.00 | RM85.50 | Vaccination sub-limit inside the medical pool |
| 06 | Gym membership | RM0 | RM600.00 | RM625.00 | RM580.00 | RM110.20 | T-shirt excluded from both company and relief |
| 07 | Laptop + sleeve + warranty | RM0 | RM800.00 | RM3,287.00 | RM2,500.00 | RM475.00 | Line items: accessories excluded, lifestyle relief capped at RM2,500 |
| 08 | Books + stationery | RM0 | RM0 | RM212.10 | RM0 | RM0 | Runs after the laptop, so the Flexi and lifestyle limits are already used |
| 09 | Kindergarten (Farah) | RM0 | RM150.00 | RM500.00 | RM500.00 | RM95.00 | Childcare subsidy plus kindergarten relief (child aged 6 or under) |
| 10 | Pharmacy supplements | RM0 | RM0 | RM132.40 | RM0 | RM0 | No patient printed (you pick Aina); everything excluded everywhere |
| 11 | Wildlife park tickets | RM0 | RM0 | RM150.00 | RM140.00 | RM26.60 | Visit Malaysia 2026 relief; parking doesn't qualify |
| 12 | Hospital bill (Danish, PDF) | RM7,191.00 | RM0 | RM859.00 | RM0 | RM0 | Room capped at RM200/day, 10% co-insurance; tonsillitis isn't a "serious disease" |

Together they give **RM4,600 of tax relief** for the year.

### The 5 demo policy documents
- **Company:**
  - Acme Employee Handbook 2026, Section 7 (PDF);
  - Acme Benefits at a Glance 2026 (image);
  - Acme HR Memo 2026-014 on optical (PDF), which creates the conflict that the memo wins.
- **Insurance:**
  - MyHealth Plus Policy Schedule (PDF);
  - MyHealth Plus Policy Wording (PDF).

---

## 6. ILMU AI and offline mode

- ILMU is called through its OpenAI-compatible API (`https://api.ilmu.ai/v1`) with one API key:
  - **`ilmu-mini-v3.3`** (fast) reads receipts;
  - **`ilmu-v3.1`** (flagship) reads the long policy PDFs.
- Replies must be JSON that matches a strict schema. A bad reply is retried once with a correction. Rate limits and server errors (429/500/503) get up to 2 retries with backoff.
- **Offline demo mode** (`DEMO_FALLBACK=1`): with no key, or with ILMU unreachable, every example receipt and demo document still works. Their saved readings are matched by the file's **SHA-256 fingerprint**, so even a renamed copy works, and the result shows an "Offline demo result" note. Any other file fails with a clear message and can be **entered manually**.
- The key lives only in `server/.env`. It is never committed, logged or sent to the browser. `GET /api/ai/status` shows whether the key works and which models it can use, without showing the key.

---

## 7. How it is built

```
web/      React 18 + Vite + TypeScript + Tailwind + framer-motion   (port 5173)
   │      pages: Snap, Receipts, Receipt, Dashboard, Account, Profile, Policy
   │      /api requests are proxied to the server
   ▼
server/   Express 4 + TypeScript + SQLite (better-sqlite3) + zod   (port 4000)
   ├─ routes/    one file per resource; validate input, call services, return JSON
   ├─ services/  database work around the engine (check a receipt, balances, policies)
   ├─ engine/    pure rule functions: insurance.ts, company.ts, tax.ts, allocate.ts, runCheck.ts
   ├─ ai/        ILMU client, receipt and policy extraction, prompts, offline fallback
   ├─ config/    rule types and schemas, editor catalog, default policies, LHDN YA2026 table
   └─ db/        migrations and seed data (Aina's family, Acme handbook, MyHealth Plus)
```

- **No login**: one demo user.
- **Rules are data**: every limit, co-payment, deadline and relief amount comes from the stored handbook config, insurance config or relief table. Nothing is hard-coded in the rules.
- **Files** are served by id (`/api/files/:id`), never by disk path.
- The full endpoint list is in [`API.md`](API.md). Judgement calls made while building are in [`DECISIONS.md`](DECISIONS.md).

---

## 8. Run it yourself

You need Node.js 20.12 or newer.

**Quickest:** from the repo root run `bash run.sh` (Git Bash on Windows, or any terminal on macOS/Linux). It installs both parts, creates `server/.env` from the example if it is missing, and starts the API and the web app together. Press Ctrl+C to stop both.

Or step by step:

```powershell
# terminal 1: the API
cd server
npm install
Copy-Item .env.example .env    # put your ILMU_API_KEY in it, or leave it empty for offline mode
npm run dev

# terminal 2: the web app
cd web
npm install
npm run dev
```

Open http://localhost:5173.

### The 90-second demo
1. **Account → Company handbook:**
   - Click "Use demo handbook (3 files)", then "Read with ILMU AI".
   - Point out the conflict card: the HR memo raises optical to RM400.
   - Click **Activate**.
2. **Account → Insurance policy:**
   - Click "Use demo policy (2 files)", read, then activate.
   - Point out that routine dental is excluded.
3. **Snap:**
   - Click "Try example receipts".
   - Pick the dental (headline) receipt plus a few others: GP visit, laptop, kindergarten.
   - Watch them being read.
4. **Open the dental receipt:**
   - It shows "Who was this for? Aina, matched".
   - Click **Looks right, check my benefits**.
5. **Show the result:**
   - insurance RM0, company RM300, you pay RM180;
   - relief RM180, about RM34.20 tax saved.
   - Click a citation chip to open the exact page.
6. **Show the laptop:** Flexi pays RM800, lifestyle relief is capped at RM2,500, and the sleeve and warranty are excluded.
7. **Dashboard:**
   - reminders;
   - balances (the family dental pool is used up);
   - mark a claim as submitted.

Use **Reset demo** in the header to start again.

### Checks
| Command (run in `server/` or `web/`) | What it checks |
|---|---|
| `npm test` (server) | 127 tests: engine rules, claims, periods, policies, AI fallback, file integrity, regressions |
| `npm test` (web) | 10 tests: router, formatting, waterfall split |
| `npm run build` | Type-check and build (both) |
| `npm run smoke` (server) | End-to-end: reads the demo documents, uploads all 12 receipts, checks every number, pays a claim. **It resets the data on the server it targets**, so point `JIMATKU_URL` at a test server. Prints `SMOKE OK` |

---

## 9. Team branches

| Branch | What it is |
|---|---|
| `main` | Ling's UI redesign and LYF's v1 backend hardening (merged pull requests #1 and #2) |
| `ling` | The redesigned UI (design system, bottom nav, Account tab, 60vw layout) |
| `LYF` | Hardening of the first (v1) backend |
| `colt-v2-backend` | Relief sub-limits and relief on out-of-pocket only, built on the v1 backend |
| `feature/receipt` | The v2 rebuild: policy pages, the three-channel engine, batch receipts, the new pages in Ling's design, tests and docs |
| **`feature/merge`** | **Everything combined**: main, ling, LYF and feature/receipt. Uses the v2 server and the rebuilt web app in Ling's design. All builds, tests and the smoke test pass |

Note: the v1 server is replaced by the v2 server in `feature/merge`. The ideas from the v1 fixes (integer sen, period-scoped limits, locked submitted claims, rejected claims freeing their limit, strict validation, relief only on what you paid yourself, the dental sub-limit) are all part of v2 and covered by its tests.

---

## 10. Limits of the prototype

- One demo user, no login, runs locally (no production deployment).
- No real LHDN e-Filing and no HR admin side. JimatKu tells you what to claim, but you still submit the claims yourself.
- **Tax figures are estimates** for planning, not tax advice. The YA2026 table was cross-checked against public Malaysian tax guides; LHDN publishes the official YA2026 rules in early 2027.
- All companies, insurers, clinics, shops and people in the demo are fictional.
