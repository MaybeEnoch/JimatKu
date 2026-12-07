# JimatKu — One receipt. Know your benefits.

**Project proposal · 7 December 2026**

> Discover what you can claim from your employer, insurance and tax relief—and keep the records to follow through.

## 1. The idea

Malaysian employees miss benefits because the rules are scattered across company handbooks, insurance policies and tax-relief guidance. They may keep a receipt without knowing whether it qualifies, overlook an unused allowance, or miss a submission deadline.

**JimatKu checks one receipt against all three sources together.** It shows the estimated company reimbursement, insurance coverage, remaining personal cost and eligible tax relief, with reasons, limits and deadlines. A built-in **Smart Ledger** keeps receipts and spending organised throughout the year.

The main product is benefits discovery and claim preparation. Tax learning, the EA decoder and filing tools support users who want help understanding or using their results. Employees can use the benefits workflow regardless of whether this is their first job or first tax return.

## 2. The problem

An employee may have a dental allowance, medical insurance and eligible tax relief, yet still struggle to answer:

- Does this expense qualify under my actual employer and insurance rules?
- Which channel should I claim from, and how much is still available?
- Which part must I pay myself, and could that part qualify for tax relief?
- What evidence do I need, and when must I submit it?

A spending total does not answer these questions. Reading each policy separately also makes it difficult to coordinate overlapping benefits and distinguish reimbursement from tax relief.

JimatKu's hypothesis is that connecting policy rules to individual receipts will help employees identify missed claims, prepare evidence and use existing entitlements more effectively. User demand and financial impact still need pilot validation.

## 3. Target users and persona

**Primary users:** Malaysian employees with employer benefits, insurance coverage or potentially eligible tax-relief expenses.

**Particularly useful for:** working parents managing family expenses, employees with several benefit categories, and people who struggle to organise receipts and claim deadlines.

**Potential buyer:** employers offering JimatKu as an employee benefit, subject to demand, privacy and pricing validation.

**Persona — Aina, a working mother.** Her employer handbook, family medical policy and receipts are stored in different places. She wants to know whether a dental visit, her child's clinic bill or a laptop purchase can be claimed, how much allowance remains, and what to prepare for HR or filing time. She needs a clear answer tied to the expense, without reading every policy again.

## 4. Core experience

### A. Set up the benefit rules

Upload the company handbook and insurance documents once. ILMU AI extracts candidate rules with source citations. The user reviews missing fields and conflicts, corrects the rules and activates a version.

This lets the checker use the user's policy terms rather than treating all employees as if they have the same allowances. The prototype includes fictional Acme and MyHealth Plus documents for demonstration.

### B. Snap, review and check a receipt

1. Upload one or several receipt images/PDFs.
2. The app reads the merchant, date, total, patient and individual items, and suggests expense classifications.
3. Review the source document beside the editable fields. Resolve uncertain readings, patient matching, total mismatches and duplicate indicators.
4. Confirm the receipt and run the benefits check.
5. See the allocation by channel, eligible relief, estimated tax reduction, remaining balances, reasons, citations and relevant deadlines.

Uploaded files and draft readings are stored during processing; confirmation is required before the ordinary upload flow produces the benefits result. The proposal does not assume that nothing is saved before confirmation.

### C. Add spending before the receipt is available

Manual entries and supported CSV imports help capture spending that would otherwise be forgotten. A missing receipt should remain visible as an evidence gap, and users can attach a receipt to an existing entry later.

The intended distinction is **possible relief awaiting evidence** versus **reviewed relief supported by a receipt**. A category suggestion or uploaded file alone does not establish legal eligibility. The prototype has possible/confirmed relief displays and evidence checks; their consistency across calculation and export paths needs further verification.

### D. Follow through from the dashboard

Track receipt history, employer and insurance balances, tax-relief pools, claim statuses and reminders. Prepare supporting claim packs, record submission and payment, and find entries that still need evidence.

The core loop is **receipt → review → benefits check → claim preparation → tracking**.

## 5. The benefits engine

**AI reads documents and suggests classifications. Rules decide amounts.** Pure TypeScript functions calculate allocations from reviewed receipt fields and policy configurations. AI-derived facts still influence eligibility, so user review remains essential.

The checker works item by item:

| Channel | What is checked | What the user sees |
|---|---|---|
| Insurance | Insured person, coverage, exclusions, co-payment, co-insurance and applicable limits | Estimated coverage, exclusions and supporting policy references |
| Employer | Eligible employee/family member, covered expense, available allowance, frequency rules and claim window | Estimated reimbursement, remaining balance and submission deadline |
| Tax relief | Eligible employee-borne expense, relationship, assessment year, shared pools and sub-limits | Eligible relief under configured rules and estimated tax reduction |

The company/insurance order follows the handbook configuration. **The bundled demo uses insurance → company → tax; company-first coordination is also supported.** The earlier reference's company-first sequence is therefore a supported option, rather than a universal rule.

The engine allocates payer amounts against the same item ledger, then assesses configured relief on the remaining eligible personal cost. Insurance + company + personal cost reconcile to the receipt total. Tax relief is a deduction used to estimate tax; it is not a fourth cash payment.

Money uses integer sen. Pending claims reserve allowance capacity; submitted and paid claims are protected against ordinary receipt edits and rechecks. A calculated allocation is not confirmation that an employer or insurer has approved payment.

## 6. Smart Ledger: keep benefits evidence throughout the year

The Smart Ledger supports the benefits checker by keeping receipts, manual spending and imported expense records together. General spending can be recorded even when it does not qualify for a claim.

- **Receipt records:** retain the source document, reviewed fields and item breakdown.
- **Evidence follow-up:** identify entries without attached receipts and distinguish potential relief from supported records.
- **Monthly overview:** spending by category, month comparisons, claim amounts, reimbursements and relief usage.
- **Money tools:** category budgets, manually tracked savings goals and simple spending indicators.
- **CSV import:** map date, description and amount columns, preview supported expense rows and confirm an import without connecting a bank account.

These features provide a reason to maintain records between claim and filing periods. The value is better use of existing expenses and benefits. Tax savings should not be presented as a reason to buy something unnecessary.

The current monthly income figure is annual EA income divided by 12, and recorded spending is not a verified bank balance or complete cash-flow statement. CSV debit/credit conventions and duplicate handling require more work before broad bank-format support can be claimed.

## 7. Headline demonstration

**Aina's RM480 dental receipt:** scaling and two fillings, with unused company dental capacity. All people, policies and documents in the demo are fictional.

| Result | Amount | Reason |
|---|---:|---|
| Insurance | RM0.00 | Routine dental excluded by the demo policy |
| Company reimbursement | RM300.00 | Annual family dental allowance used in full |
| Aina's remaining cost | RM180.00 | RM480 minus RM300 |
| Tax relief under demo rules | RM180.00 | Eligible remainder within the configured medical/dental limits |
| Estimated tax reduction | RM34.20 | RM180 × the seeded profile's 19% marginal rate |

The company claim deadline is **15 January 2027**, taken from the fictional handbook. It is separate from a tax-filing deadline. The tax figure is a planning estimate using the bundled configuration, and the 19% rate belongs to the seeded family profile.

### Three-minute pitch flow

1. **Problem:** Aina has the receipt but does not know what she can claim.
2. **Policy setup:** show the handbook/insurance rules and the optical memo conflict, with citations.
3. **Receipt check:** review the RM480 dental receipt, then show insurance RM0, company RM300 and personal cost RM180.
4. **Relief:** explain RM180 eligible relief and RM34.20 estimated tax reduction as different amounts.
5. **Follow-through:** show the used dental pool, submission reminder, claim status and evidence records.
6. **Broader coverage:** briefly show the laptop or child GP example, then the monthly ledger. Mention learning and filing tools as supporting features.

The isolated offline smoke check verified all 12 bundled receipts in sequence, including RM4,600 total receipt-based relief and recording the RM300 dental claim as paid. Shared limits make sequence relevant. The bundled RM480 receipt replaces the older references' RM180/RM450 examples for this pitch.

## 8. Supporting tax and accessibility features

The repository also contains:

- English, Bahasa Melayu and Simplified Chinese interface/lesson resources.
- A glossary and guided tax explanations, including help for first-time filers.
- An EA decoder with review, manual entry and a fictional sample.
- A simplified annual pay-or-refund estimate using selected reliefs, PCB and zakat inputs.
- Pre-filing evidence checks and a printable practice sheet with copyable values.
- Claim-pack CSV and printable HTML exports.

These extend the benefits workflow into preparation and understanding. The app does not submit tax returns, HR requests or insurance claims automatically. Language coverage is incomplete in some screens, generated reasons and exports; native BM/Chinese lesson review is pending.

## 9. Technology and prototype status

| Layer | Current choice |
|---|---|
| Frontend | React 18, Vite, TypeScript, Tailwind CSS and framer-motion |
| Backend | Node.js, Express 4, TypeScript and Zod |
| Storage | SQLite through better-sqlite3, with retained receipt/policy files |
| Extraction | Server-side ILMU client for receipts, policies and EA forms |
| Rules | TypeScript calculation functions and versioned policy/configuration data |
| Deployment packaging | Node 22 Docker image serving the API and built web app |

Offline readings for bundled receipts and policy documents are matched by their SHA-256 fingerprints. Arbitrary uploads need live extraction or manual handling. EA demo fallback instead returns a labelled fictional sample when enabled.

The latest repository checks on 7 December 2026 passed **272 server tests, 10 web tests, both builds and the isolated 12-receipt offline smoke workflow**. This establishes tested software behaviour, not legal correctness or production readiness. Live AI extraction, browser/print behaviour and the hosted deployment were not verified in that review.

## 10. Limits and next delivery priorities

The prototype already contains the core receipt/policy checker, balances and tracking, plus the ledger and supporting tax tools. The next work is to make those paths consistent and suitable for a controlled pilot.

| Priority | Required work |
|---|---|
| Benefits accuracy | Review extracted-policy handling, tax-relief eligibility and both tax configurations against current authoritative sources |
| Claim consistency | Make claim packs use reimbursable allocations rather than whole receipt totals; enforce consistent pack/claim transitions |
| Evidence checks | Correct false reimbursement-overlap findings and ensure changed financial facts reopen dismissed audit findings |
| Tax estimates | Reconcile profile-based receipt savings with EA-based annual estimates; correct relief caps and year selection |
| Ledger reliability | Verify possible/confirmed totals across displays and exports, improve CSV conventions and duplicate checks |
| Usability | Observe receipt review and claim preparation tasks; inspect printed output and review BM/Chinese content |
| Real-user readiness | Add authentication, user isolation, document access controls and reviewed retention/deletion processes |

The current app has one shared demo account without authentication. Receipt/policy documents are retained on the server, and live extraction sends source files to ILMU. Device-only storage, anonymous processing and employer-only aggregate reporting are not implemented guarantees. Use fictional documents until the personal-data workflow is ready.

The original reference documents inform product direction; their planned architecture, privacy promises and unchecked scope are not evidence that those features are implemented.

## 11. Business model and impact

**Proposed model:** free for employees; employers pay per employee as an HR perk. Pricing and willingness to pay need validation. Any employer-facing reporting should use appropriately protected aggregate information; an employer reporting portal and its privacy controls remain future work.

Measure benefits outcomes directly:

| Metric | What it establishes |
|---|---|
| RM reimbursement actually received | Employer/insurance payments recorded after claims, separate from estimated eligibility |
| Estimated tax reduction | Tax effect of eligible relief under the supported calculation, separate from the relief amount |
| Receipts rescued | Entries moved from missing evidence to reviewed supporting records |
| Claims submitted before deadline | Follow-through on identified opportunities |
| Time to understand a receipt result | Whether amounts, exclusions and next actions are clear |

Start with observed tasks using fictional policies and receipts: can employees find the company allocation, distinguish relief from cash reimbursement, identify a deadline and attach missing evidence? Then test a controlled pilot after financial and privacy issues are addressed. Participant outcomes, recovered-money totals and commercial traction are not yet established.

## 12. The next ask

Seek an employer pilot partner, employees willing to test receipt and claim-preparation tasks, a Malaysian tax practitioner to review relief rules, and native BM/Chinese reviewers for the content. Measure extraction, hosting and support costs before setting prices.

JimatKu's central promise is straightforward: **turn receipts and scattered benefit rules into clear claim opportunities, organised evidence and practical next steps.**
