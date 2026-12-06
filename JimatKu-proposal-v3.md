# JimatKu v3 — Your First Tax Year, Explained

> **Tagline:** Learn tax from zero. Know what to file, what you owe, and what to claim — in English, Bahasa Melayu or 中文.

**Version:** v3 (supersedes v2 and the team's PROPOSAL.md; do not edit the original files, work on a copy)
**Status:** Draft for team review · **Date:** 6 Dec 2026
**Scope: everything requested is built at full depth. No "lite" versions and no time limit.**

---

## 0. What changed from v2

| | v2 | v3 |
|---|---|---|
| Main idea | Snap a receipt, check benefits and tax relief | **Teach a beginner Malaysian income tax from zero, step by step** |
| Main user | Employees who miss benefits | **University students and first-job workers** who know nothing about tax |
| Languages | English | **English, Bahasa Melayu, 中文 (简体)** |
| Receipt waterfall | The whole product | **Step 5 of the journey** ("Find your reliefs"). Kept as is. |
| New | — | Guided 8-step journey, EA form decoder, "Pay or refund?" estimate, filing-day cheat sheet, pre-filing check, claim pack (报账), monthly statement |

**Kept from v2:** Smart Ledger (receipt-first, auto-split, confirm screen), claim waterfall (company → insurance → tax), duplicate check, rules-decide / AI-reads principle, tech stack.

---

## 1. Problem

Many Malaysians start their first job and meet income tax with no teacher.

- Nobody explains what **EA form, PCB, TIN, relief, rebate** mean.
- Official portals and guides assume you already know the words.
- Free guides exist, but they are only reading. They do not use *your* numbers.
- Result: people file late, miss reliefs, overpay, or do not file at all. Many students do not know that tax already taken from their salary (PCB) can come back as a refund.

**Evidence to collect (before the demo):** WhatsApp poll to 15 classmates:
1. Do you know what PCB is? 2. Have you ever filed tax? 3. Which step scares you most? Put the result on the problem slide.

## 2. Target user and persona

**Who:** University students (internship or part-time income) and fresh graduates in their first job, aged 20–25.

**Persona — Aina, 22.** Just started her first job. Salary RM4,500 a month. She has an EA form (annual pay statement) in her email and no idea what to do with it. She asks friends, gets three different answers, and is scared of making a mistake.

**What she needs:** plain words, one step at a time, in her own language, using her own numbers. A clear answer to "Do I pay or get money back?"

## 3. Solution in one view

An app that walks the user through their **first tax year** in 8 steps. Each step is: **Learn (60 seconds) → Do → Check.**

Three special features that a static guide cannot do:
1. **EA form decoder** — snap or upload the EA form. The app explains every number in plain words, in the user's language, and fills the calculator.
2. **"Pay or refund?" estimate** — shows income → reliefs → tax by band → minus PCB already paid → refund or balance, with a simple chart.
3. **Filing-day cheat sheet** — an ordered list of the numbers to type on filing day, with copy buttons. The app guides. The user files.

Plus the v2 engine: receipt scan, auto-split, claim waterfall, now used as **Step 5**.

## 4. Coverage table — every item you asked for

| # | Requested | How v3 covers it | Depth |
|---|---|---|---|
| 1 | Teach tax from zero, every step | 8-step journey (Section 5) | **Full** |
| 2 | Beginner-friendly, easy UI | UI rules (Section 8) | **Full** |
| 3 | 3 languages (EN / BM / 中文) | i18n + glossary (Section 7) | **Full** UI and lessons; AI-drafted, native-checked |
| 4 | Receipt parsing | Existing, kept | **Full** |
| 5 | Tax relief eligibility | Existing waterfall = Step 5 | **Full** |
| 6 | Daily expenses | Quick add + receipt snap + bank/e-wallet CSV import | **Full** |
| 7 | Monthly statement | Full statement per month: income, spending by category, claimed, reimbursed, relief used, missing receipts, month-on-month change. Printable / PDF. | **Full** (6.6) |
| 8 | Auto audit | **Pre-filing check** with all 6 rules, plus a monthly auto audit that runs when a statement is opened (6.4) | **Full** |
| 9 | Financial management | Monthly budgets by category, savings goals, "set aside for tax" amount, spending insights (6.6) | **Full** |
| 10 | Teach 报账 (reimbursement) | Dedicated lesson + **Claim pack** builder and export (6.5) | **Full** |
| 11 | "Do something special" | EA decoder, Pay-or-refund, cheat sheet | **Full** |

Every item above gets built in full. Section 12 gives the build order.

## 5. The journey (8 steps)

Every step has: goal in one sentence, a 60-second lesson card, one action, one check, and a "Why do I need this?" line.

| Step | Title | Learn | Do | Check |
|---|---|---|---|---|
| 0 | What is income tax? | What it is, who it is for, what the government does with it. Why a first job matters. The "YA" idea: income earned in 2026 is filed in 2027. | Pick language and year | 1 quiz question |
| 1 | Do I need to file? | The income threshold (from config, see Section 11). Even below it, you may get PCB back. | Enter yearly income → app answers *Must file / Not required / Maybe file for refund* | Result shown with the rule used |
| 2 | Get your tax number | What a TIN is. Where and how to register. | Checklist + official link | "I have my TIN" |
| 3 | Get into the filing portal | How to get access. What you need ready. Scam warning: never share your login. | Checklist + official link | "I can log in" |
| 4 | Collect your papers | EA form (what it is, who gives it), receipts, bank info. | Upload EA form → **EA decoder** | Confirm each number |
| 5 | Find your reliefs | What a relief is. Self RM9,000 is automatic. Others need receipts. Reimbursed money cannot be claimed twice. | Snap receipts → **waterfall** | Relief total shown |
| 6 | Estimate and prepare | Chargeable income, bands, rebate, PCB. | See **Pay or refund?** and **cheat sheet** | Pre-filing check passes |
| 7 | After you submit | Keep records for years, what a refund looks like, what to do if you made a mistake, next year's plan. | Save the year summary | "Done" badge |

Progress bar at the top ("Step 4 of 8"), time estimate per step, can resume where you left.

Lessons content is written in a separate file (`content/lessons.{en,ms,zh}.json`). Each lesson has a `source_url` and `last_checked` date.

## 6. Feature specs

### 6.1 EA form decoder (special feature 1)

- **Input:** photo or PDF of an EA form. Fallback: a built-in **fictional sample EA form**, and manual entry.
- **Processing:** ILMU vision reads the form into a fixed JSON schema. The AI only **reads text**. It does not decide any tax number.
- **Fields (seed, check against a real EA form):** employer name, gross salary, bonus, allowances, other income, EPF (employee), SOCSO, EIS, PCB paid, zakat paid.
- **Confirm screen:** every field is shown with a confidence flag. User fixes any wrong number before use.
- **Tap-to-explain:** each field has a "What is this?" card in the user's language. Key beginner card: **PCB is tax already paid for you from your salary. You still file. If too much was taken, you get money back.**
- **Privacy:** do not store the IC number or full name. Mask on screen. Delete the uploaded image after parsing. Store only the confirmed numbers.
- **Offline fallback:** if ILMU fails, load the sample parse so the demo never breaks.

### 6.2 "Pay or refund?" estimate (special feature 2)

Pure code, no AI. Function `estimateTax(facts, inputs)`:

```
employment income (from EA)
− reliefs (self + EPF/SOCSO/EIS from EA + receipts from waterfall + user toggles)
= chargeable income
→ tax by band (table in config)
− rebate if eligible (config)
− PCB paid − zakat paid
= REFUND  or  BALANCE TO PAY
```

- Show the band table with the user's income highlighted, and a bar chart of "where your income goes".
- Always show "Estimate only. Check with LHDN."
- Show **what changed** when a relief is added (example: "+RM150 dental → tax down RM9").

### 6.3 Filing-day cheat sheet (special feature 3)

- Ordered list in the same order the official form asks (section names to be checked against the real e-Filing screens).
- Each row: label in the user's language, the number, **Copy** button.
- Not a copy of any official screen. Plain list. Labelled "Practice list, not MyTax."
- Print / save as PDF.

### 6.4 Pre-filing check (the "auto audit")

Rule-based, runs on the user's own data. Each finding has: severity, plain explanation, and a "Fix it" link.

| Rule | Example message |
|---|---|
| R1 Missing receipt for a claimed relief | "You claimed RM250 but no receipt is attached." |
| R2 Over a limit or sub-limit | "Dental is capped at RM1,000. You entered RM1,300." |
| R3 Reimbursed amount counted again as relief | "Your company paid RM300 of this. Only RM150 can be claimed." |
| R4 Paid outside the tax year (not 1 Jan–31 Dec) | "This receipt is dated 2025. It belongs to another year." |
| R5 Possible duplicate receipt | "Looks like the same receipt as 12 Nov." |
| R6 Cosmetic / non-eligible item | "Teeth whitening is not eligible dental." |

Step 6 shows a green tick only when no *High* finding is open.

**Monthly auto audit:** the same engine also runs whenever a monthly statement is opened. It adds two checks: **R7** a spending spike (a category is much higher than the user's own 3-month average) and **R8** a repeated charge (same merchant and amount twice in a month). Findings appear at the top of the statement with a "Fix it" link.

### 6.5 报账 (reimbursement) lesson and claim pack

- **Lesson:** What reimbursement is. What a company usually needs (itemised receipt with date, amount and company name, submitted within the company's deadline). Why a reimbursed amount **cannot** also be a tax relief (assumption to verify, Section 11).
- **Claim pack builder:** choose a date range and tick the receipts → one printable page with the receipt images, a summary table (date, merchant, category, amount) and the total to claim. Download as PDF (print) and CSV.
- **Status tracking:** each claim is *Draft → Submitted → Paid*. When marked *Paid*, the waterfall treats that amount as reimbursed, so relief is not claimed on it (rule R3).
- **"How to submit" checklist:** short checklist in the user's language: itemised receipt, date, amount, company name, form, deadline, who to send it to.

### 6.6 Monthly statement and money management (full)

**Daily expenses:** Quick add, receipt snap, and **bank / e-wallet CSV import** (no bank login; user uploads a file, maps columns once, confirms rows, duplicates are flagged).

**Monthly statement** (one per month, printable / PDF):
- Income, total spending, net.
- Spending by category (bars), compared with last month.
- Amount claimed from company, from insurance, reimbursed, and relief used so far this year.
- Receipts still missing and audit findings (Section 6.4, R7–R8).

**Financial management:**
- **Budgets:** set a monthly budget per category. Bars turn amber at 80% and red at 100%.
- **Savings goals:** name, target amount, target date, simple progress bar.
- **Set aside for tax:** if the latest estimate is a balance to pay, show a monthly amount to save. If it is a refund, say so.
- **Spending insights:** 3 plain-language lines per month, generated by code (for example "Food was 35% of spending, up 8%"). AI may reword them, never calculate them.

### 6.7 Smart Ledger (kept from v2)

Receipt-first: snap → parse → auto-split by line item → confirm screen (totals check, duplicate check) → waterfall (company → insurance → tax). Manual Quick add. Relief status: Possible / Confirmed / Not relevant. Rules decide eligibility and money. AI only reads receipts, suggests categories and explains.

## 7. Three languages

- **Languages:** English, Bahasa Melayu, 中文 (Simplified).
- **Switch:** always visible in the header. Remembered per user. Works on every screen, including lessons, errors, the audit and the cheat sheet.
- **Method:** `react-i18next`, one JSON file per language, **no hardcoded text** in components.
- **Glossary:** one fixed list of terms (Appendix A). The same term is used everywhere. Tap any underlined term to open a short meaning card.
- **Quality:** AI drafts BM and 中文. A native speaker (team member) reviews the glossary and the Step 0, 4 and 6 lessons. Mark the rest "AI translated, reviewed on [date]".
- **Rule:** rules, numbers and dates come from config, not from translated text.

## 8. UI rules for total beginners

1. One idea per screen. Big buttons. Mobile first.
2. Never use a tax word without a tap-to-explain.
3. Show "Step X of 8", time needed, and what you will get at the end.
4. Use examples with a real person ("Aina earned RM54,000 …").
5. Numbers formatted in RM with separators. Plain language for results ("You will get about RM249 back").
6. Friendly errors: say what to do next.
7. Minimum body text 16px. Strong contrast. Works with one thumb.
8. Practice screens use our own layout, labelled **"Practice mode, not MyTax"**. Never copy LHDN or MyTax screens, logos or colours. Never ask for real login details.

## 9. Architecture

**Stack (unchanged):** React + Vite + TypeScript + Tailwind · Node + Express (TS) · SQLite (better-sqlite3) · ILMU AI (vision OCR, explanations) with offline demo fallback.

**Additions:**
- `react-i18next` for languages.
- Small SVG or Recharts for the band chart.
- Print-friendly HTML pages for claim pack, statement and cheat sheet (Save as PDF). No heavy PDF library needed.

**Principle:** deterministic code for every number and every eligibility decision. AI for reading text, suggesting categories and explaining in plain words. Every AI explanation must show which rule produced the number.

**New API routes:**

| Route | Purpose |
|---|---|
| `POST /api/ea/parse` | Image/PDF → EA JSON (AI) |
| `POST /api/tax/estimate` | Inputs → chargeable income, tax, refund/balance (code) |
| `GET /api/tax/cheatsheet` | Ordered values for filing day |
| `GET /api/audit/prefiling` | Run rules R1–R6 |
| `GET /api/statements/monthly?m=YYYY-MM` | Monthly statement + monthly audit |
| `POST /api/import/csv` | Bank / e-wallet CSV import with column mapping |
| `GET/POST/PUT /api/budgets` | Category budgets |
| `GET/POST/PUT /api/goals` | Savings goals |
| `GET/POST /api/claim-packs` · `GET /api/claim-packs/:id/export` | Build, track (Draft/Submitted/Paid) and export claim packs |
| `GET/PUT /api/progress` | Journey progress |

**New tables:** `profiles` (language, tax year, employer), `ea_records` (confirmed numbers only, no IC), `lesson_progress`, `audit_findings`, `budgets`, `goals`, `claim_packs`, `claim_pack_items`, `import_batches`. Existing: `transactions`, `transaction_items`, `receipts`, `claims`, `keyword_rules`, `relief_pools`.

**Config, not code:** `config/tax_facts.json` holds every number that can change or that I could not verify: filing threshold, rates, reliefs, rebate, deadlines, login method, form name. Each entry has `value`, `source_url`, `last_checked`, `verified` (true/false). The UI shows a small "Last checked [date] · Source" under any lesson that uses one. Unverified values show a "Check with LHDN" note.

## 10. Demo scenario (fictional data)

**Aina**, RM4,500 a month, first job. Sample EA (fictional): gross RM54,000 · EPF RM5,940 · PCB RM1,200.

Example run (seed rates, recompute after verifying):
- Income RM54,000 − self RM9,000 − EPF relief RM4,000 = chargeable **RM41,000** → tax **RM960**.
- PCB paid RM1,200 → **refund RM240**.
- Step 5: dental receipt RM450 (scaling 180 + filling 270). Company pays RM300. Out of pocket RM150 → relief RM150 → chargeable RM40,850 → tax **RM951** → refund becomes **RM249** (tax down RM9).

**3-minute script**
| Time | Show |
|---|---|
| 0:00 | Problem slide with poll result. "Aina got an EA form and does not know what it is." |
| 0:25 | Open app in **中文**. Step 0 in 20 seconds. |
| 0:45 | Upload sample EA → decoder explains PCB → confirm numbers. |
| 1:30 | Step 5: snap the RM450 dental receipt → company RM300 + relief RM150. |
| 2:00 | Step 6: **"You will get about RM249 back."** Chart. Pre-filing check ✓. |
| 2:25 | Cheat sheet with copy buttons. Switch language to **BM** to show 3 languages. |
| 2:45 | Impact + roadmap + ask. |

Record a backup video of this run.

## 11. Facts to verify before they go into lessons

All values live in `config/tax_facts.json` with `verified: false` until someone checks `hasil.gov.my`.

| Fact | Conflict / risk | Status |
|---|---|---|
| Filing threshold | Several guides say RM34,000 a year after EPF. One source says RM37,333 for YA2025. | **Verify** |
| Login method | Older guides: PIN. Newer: digital certificate. | **Verify** |
| Form name for employees | Guides: Form BE. 2026 news: "BN" for YA2025. | **Verify** |
| YA2026 deadline | YA2025 was extended from 30 Apr to 15 May 2026. YA2026 not confirmed. | **Verify** |
| Tax rates (YA2026) | Seed table below. Budget 2027 proposes changes for YA2027 only. | **Verify** |
| Relief amounts (self, EPF, medical, dental sub-limits) | Seed values from earlier years. | **Verify** |
| Individual rebate (seed RM400 when chargeable ≤ RM35,000) | Seed. | **Verify** |
| Reimbursed amount excluded from relief | Assumption. | **Verify** |
| EA-to-form field mapping and refund timing | Came from blogs. | **Verify** |
| Demo persona's tax band | v2/team demo used 19%. A fresh graduate lands in the 3–6% band. | **Fixed** in this version |

**Seed rate table (resident, seed only):** 0–5,000: 0% · 5,001–20,000: 1% · 20,001–35,000: 3% · 35,001–50,000: 6% · 50,001–70,000: 11% · 70,001–100,000: 19% · 100,001–400,000: 25% · 400,001–600,000: 26% · 600,001–2,000,000: 28% · above 2,000,000: 30%.

**Test fixtures (computed by running the table above):** 0 → 0 · 5,000 → 0 · 20,000 → 150 · 28,000 → 390 · 35,000 → 600 · 40,850 → 951 · 41,000 → 960 · 50,000 → 1,500 · 70,000 → 3,700 · 100,000 → 9,400. With the seed rebate, 28,000 → 390 − 400 → 0.

## 12. Build order (no time limit)

Build in this order. Each phase is finished and tested before the next one starts.

| Phase | Work |
|---|---|
| **1. Foundation** | Poll classmates. Verify Section 11 facts. `tax_facts.json`, `estimateTax()` + tests. Language switch + glossary. Journey shell. Lessons in EN, then BM and 中文. |
| **2. Special features** | EA decoder + confirm screen + sample EA. Pay-or-refund + chart. Cheat sheet. Receipt waterfall plugged into Step 5. |
| **3. Audit and 报账** | Pre-filing check R1–R6. 报账 lesson. Claim pack builder, export and status tracking. |
| **4. Money management** | Bank/e-wallet CSV import. Monthly statement + monthly audit R7–R8. Budgets, goals, set-aside-for-tax, insights. |
| **5. Polish and proof** | Native review of BM and 中文. Full test pass in all 3 languages. Rehearse the 3-minute demo. Record a backup video. Slides. |


**Suggested split (roles TBC):** A: journey UI + i18n · B: EA decoder + AI + CSV import · C: tax engine + audit + tests · D: statement, budgets, goals, claim pack · E (or A/D part-time): content, translation review, slides, poll.

## 13. Risks

| Risk | Likelihood | Plan |
|---|---|---|
| Tax facts are wrong or out of date | Medium | Config + "last checked" + "estimate only" label. Verify before writing lessons. |
| ILMU fails to read the EA form | Medium | Sample EA + manual entry + offline fallback |
| Translations contain wrong tax terms | Medium | Fixed glossary + native review of key lessons |
| Looks like a government site | Low | Own design, "Practice mode, not MyTax", no logos, no real login |
| Large scope (full depth on every item) | Medium | Build in phases (Section 12). Finish and test each phase before the next. |
| Personal data in EA form | Medium | Do not store IC or name, delete image after parse, confirm screen only stores numbers |
| Giving tax advice | Medium | "Estimate, not tax advice." Link to LHDN on every result. |

## 14. Why this wins

- **Real user, real use:** every working Malaysian must do this, and first-timers are lost. Poll evidence + classmates test it.
- **Not just "AI decides":** code decides the numbers, AI reads and explains. The user stays in control.
- **Special:** EA decoder, "Pay or refund?" and the claim waterfall use *your* numbers. Static guides cannot do this.
- **Inclusive:** 3 languages, built for beginners.

**Impact metrics (for the pitch):** steps completed per user, time to finish (target under 20 minutes), RM refund found, RM recovered from company or insurance, receipts rescued, % of users who say they understand PCB after.

**Business model:** free for students. Licence to universities (career centres) and employers (onboarding for new hires). Never sell personal data.

**Roadmap (after the hackathon):** e-invoice pre-fill when LHDN's pilot opens, spouse and dependants, YA2027 rates, direct bank connections, employer HR integration.

---

## Appendix A — Glossary (draft; native review needed)

| English | Bahasa Melayu | 中文 |
|---|---|---|
| Income tax | Cukai pendapatan | 所得税 |
| Year of assessment (YA) | Tahun taksiran | 课税年 |
| Tax identification number (TIN) | Nombor Pengenalan Cukai (TIN) | 税号 (TIN) |
| EA form (annual pay statement) | Borang EA (penyata gaji tahunan) | EA 表格（年度薪资单） |
| PCB / MTD (monthly tax deduction) | Potongan Cukai Bulanan (PCB) | 每月预扣税 (PCB) |
| Employment income | Pendapatan penggajian | 受薪收入 |
| Tax relief | Pelepasan cukai | 税务减免 |
| Chargeable income | Pendapatan bercukai | 应课税收入 |
| Tax rebate | Rebat cukai | 税务回扣 |
| Tax refund | Bayaran balik cukai | 退税 |
| Balance of tax to pay | Baki cukai yang perlu dibayar | 须补缴税款 |
| e-Filing | e-Filing (e-Fail) | 网上报税 (e-Filing) |
| Receipt | Resit | 收据 |
| Reimbursement | Tuntutan balik perbelanjaan | 报销 / 报账 |
| Employer | Majikan | 雇主 |

## Appendix B — Definition of done

- [ ] Whole journey (Step 0–7) works in EN, BM and 中文 with no leftover English in BM/中文 screens.
- [ ] Sample EA → confirm → estimate → cheat sheet works end to end without internet.
- [ ] RM450 dental receipt gives company RM300 + relief RM150.
- [ ] `estimateTax()` passes all fixtures in Section 11.
- [ ] Pre-filing check shows R1–R6 on a seeded bad case and clears when fixed. Monthly audit shows R7–R8.
- [ ] Monthly statement shows income, spending by category, claimed, reimbursed, relief used, missing receipts. Prints to PDF.
- [ ] Budgets turn amber at 80% and red at 100%. Savings goals track progress. "Set aside for tax" matches the estimate.
- [ ] Bank/e-wallet CSV import works with column mapping and flags duplicates.
- [ ] Claim pack: pick receipts → printable page + CSV. Status Draft → Submitted → Paid. Paid amount blocks relief on it.
- [ ] 报账 lesson exists in all 3 languages.
- [ ] No unverified fact is shown without a "check with LHDN" note.
- [ ] No LHDN branding, no real login fields.
- [ ] Backup demo video recorded.
