# JimatKu API

Base URL: `http://localhost:4000` (the web app proxies `/api`). JSON in and out, except uploads (`multipart/form-data`, field `files`). There is no login: every call acts for the single seeded user.

**Money is always integer sen** (`48000` = RM480.00). Dates are `YYYY-MM-DD`. "Today" can be pinned with `JIMATKU_TODAY` (tests use 2026-12-04).

## Errors

Every error has the same shape:

```json
{ "error": { "code": "receipt_locked", "message": "a claim was submitted for this receipt", "details": null } }
```

| Status | Codes |
|---|---|
| 400 | `validation_failed` (zod `details` with field paths), `bad_request`, `invalid_id`, `invalid_member`, `invalid_documents`, `no_files` |
| 404 | `not_found`, `version_not_found`, `document_not_found`, `job_not_found` (also any unknown `/api/*` path) |
| 409 | `invalid_transition`, `claim_exists`, `receipt_locked`, `receipt_busy`, `not_checked`, `cannot_retry`, `no_file`, `extraction_in_progress`, `version_not_draft`, `self_exists`, `self_immutable`, `self_undeletable`, `member_has_claims` |
| 413 | `file_too_large` (10 MB per file) |
| 415 | `unsupported_file_type` (checked from the file bytes, not the name) |
| 422 | `policy_invalid` (`details`: `[{ path, message }]`), `receipt_incomplete` |
| 500 | `internal_error` |

Receipt and policy reading errors are stored on the receipt or job, not thrown: `ai_not_configured`, `ai_unreachable`, `ai_timeout`, `ai_invalid_output`, `pdf_too_many_pages`, `file_missing`, `interrupted`.

## Health and AI status

| Method | Path | Response |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok" }` |
| GET | `/api/ai/status` | `{ configured, baseUrl, receiptModel, docModel, reachable, availableModels, fallbackEnabled }`. Reachability is cached for 5 minutes; always 200; never contains the key. |

## Profiles (who is using the app)

Every endpoint below this section acts for one profile, chosen by the `X-Profile-Id` header or the `jimatku_profile` cookie (the web app sets the cookie). With neither it uses profile 1; an id that does not exist is `404 profile_not_found`, and no profile at all is `409 no_profile`. These endpoints need no profile:

- `GET /api/profiles` -> `{ profiles: [{ id, name, employerName, isDemo, createdAt }], demoOnly, demoFilling }`; `demoFilling` is true while the server adds the Demo's sample data
- `POST /api/profiles` `{ name, dob, employerName?, employmentType?, employmentStartDate?, estAnnualChargeableIncomeSen? }` -> 201 `{ profile }`: an empty profile with only its owner as the "self" member. `403 profiles_disabled` when `demoOnly`.
- `POST /api/profiles/demo` -> `{ profile }`: the Demo profile (created on first call, then returned as is).
- `POST /api/profiles/:id/reset` -> `{ profile }`: Demo only; wipes it back to the starting state. `409 not_demo` otherwise.
- `DELETE /api/profiles/:id` -> 204: deletes the profile, its rows and stored files. `403` for real profiles when `demoOnly`.

For the Demo profile only, an `X-Demo-Today: YYYY-MM-DD` header (not after today) makes that one request run as if it were that day. The sample-data script uses it to add past receipts and claims. It needs the profile to be named by header or cookie, and is ignored otherwise.

## Profile

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/profile` | | `{ user, members }`: `user` = `{ name, employerName, employmentType, employmentStartDate, estAnnualChargeableIncomeSen, taxResident, marginalTaxRatePercent }`; each member = `{ id, name, relationship, dob, age, isDisabled, isStudying, aliases }` |
| PATCH | `/api/profile` | any of `name`, `employerName`, `employmentType` (`permanent_confirmed`, `probation`, `contract_12m_plus`, `intern_or_short_contract`), `employmentStartDate`, `estAnnualChargeableIncomeSen`, `taxResident` | the full profile. Omitted fields and the members are kept. |
| POST | `/api/profile/members` | `{ name, relationship (spouse, child, parent, grandparent), dob, isDisabled?, isStudying?, aliases? }` | 201 with the member. A second `self` gives 409 `self_exists`. |
| PATCH | `/api/profile/members/:id` | same fields, all optional | the member |
| DELETE | `/api/profile/members/:id` | | `{ status: "ok" }` (archived, not deleted; the self member gives 409) |

## Policies (`:kind` = `company` or `insurance`)

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/policies/:kind` | | `{ config, versionId, version, source, activatedAt, documentIds, summary, documents }` for the active version |
| GET | `/api/policies/:kind/catalog` | | the editor catalog: groups and fields with labels, help text and controls |
| GET | `/api/policies/:kind/template` | | `{ config }`: an empty valid starting point |
| GET | `/api/policies/:kind/versions` | | `{ versions: [{ id, version, status (draft, active, archived), source (seed, ai, fallback, manual), createdAt, activatedAt, documentIds, summary }] }` |
| GET | `/api/policies/:kind/versions/:id` | | the version with its `config` |
| GET | `/api/policies/:kind/versions/:id/diff?from=<id>` | | `{ changes: [{ path, label, before, after }] }`: what changed from version `from` to this one |
| POST | `/api/policies/:kind/versions/:id/activate` | | `{ activated, versionId, version, pendingReceiptsAffected }`. Archived versions can be activated again (rollback). |
| POST | `/api/policies/:kind/drafts` | `{ from: "active" \| "template" \| <versionId> }` | 201 with the new draft and its `config` |
| PUT | `/api/policies/:kind/draft/:versionId` | the full config | the saved draft, plus `diffVsActive: [{ path, label, before, after }]`. 422 `policy_invalid` with field paths; 409 `version_not_draft`. |
| POST | `/api/policies/:kind/reset-demo` | | activates a new version with the bundled demo config |
| POST | `/api/policies/:kind/documents` | multipart `files` (1 to 10 PDF or images) | 201 `{ uploaded: [document + duplicate], documents }`. A file already uploaded returns the existing document. |
| PATCH | `/api/policies/:kind/documents/:id` | `{ title?, issuedOn?, precedence? }` | the document |
| DELETE | `/api/policies/:kind/documents/:id` | | `{ deleted: true, id }` |
| POST | `/api/policies/:kind/extract` | `{ documentIds: string[] }` (in precedence order) | 202 `{ jobId }`. 409 `extraction_in_progress` while another job runs. |
| GET | `/api/policies/:kind/extract/:jobId` | | `{ id, kind, status (queued, running, succeeded, failed), stage, progress, usedFallback, error?, result? }`; `result` = `{ draftVersionId, config, conflicts, missing, warnings, diff }` |

A document is `{ id, kind, fileId, fileName, title, issuedOn, precedence, mime, sizeBytes, sha256, uploadedAt, fileUrl }`. File URLs are `/api/files/:id`; no response contains a file-system path.

## Receipts

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/receipts/batch` | multipart `files` (up to 20), `savedReadings=1` to read the bundled examples from their saved results instead of ILMU AI | 202 `{ batchId, items: [{ receiptId, fileName, fileUrl, status }] }`. A file uploaded before gives `status: "duplicate", duplicateOf`. Reading runs in the background, 3 at a time. |
| GET | `/api/receipts/batches/:batchId` | | `{ batchId, items: [{ receiptId, fileName, fileUrl, status, stage, progress, merchantName, totalSen, warnings, error }] }` |
| POST | `/api/receipts/manual` | optional: the same fields as PATCH (Quick add) | 201 with the receipt (source `manual`, no file). With no body it is blank, to fill in on the review form; with fields it is filled in one call. 400 `invalid_member` creates nothing. |
| GET | `/api/receipts` | query `status`, `from`, `to`, `memberId`, `missingReceipt=1` | `{ receipts: [header + reliefStatus + summary] }`, where `summary` = `{ insuranceSen, companySen, outOfPocketSen, reliefSen, estTaxSavedSen }` once checked. `missingReceipt=1` lists only entries whose `reliefStatus` is `possible`. |
| GET | `/api/receipts/:id` | | the header, `reliefStatus`, `lineItems`, `reviewIssues`, `currentCheck` (a CheckResult or null), `claims`, `taxReliefRecords`, `locked` |
| POST | `/api/receipts/:id/attach` | multipart `file` (image or PDF) | the receipt, now with its file. For a hand-added entry: the relief becomes `confirmed` and a checked entry is re-checked; the typed fields stay. 409 `already_has_receipt`; 409 `duplicate` with `details.duplicateOf` when the file was uploaded before. |
| PATCH | `/api/receipts/:id` | any header field (`documentType`, `merchantName`, `date`, `dischargeDate`, `patientMemberId`, `diagnosis`, `totalSen`, ...), `lineItems: [{ description, quantity, unitPriceSen, amountSen, expenseType, flags }]`, `preApprovalConfirmed`, `totalMismatchAccepted`, `acknowledgeWarnings` | the receipt. Editing a checked receipt cancels its pending claims and returns it to `ready`. 409 `receipt_locked` once a claim is submitted. |
| POST | `/api/receipts/:id/confirm` | | the CheckResult. 422 `receipt_incomplete` while review issues remain. |
| POST | `/api/receipts/:id/check` | | re-check a checked receipt with the active settings; claim ids are kept |
| POST | `/api/receipts/confirm-all` | `{ receiptIds: number[] }` | `{ results: [{ receiptId, ok, result?, error? }], skipped: [{ receiptId, reason }] }`. Ready receipts are checked in receipt-date order, so earlier receipts use shared limits first. |
| POST | `/api/receipts/recheck-pending` | | `{ rechecked, changed }`: re-check every receipt with pending claims (after activating new settings) |
| POST | `/api/receipts/:id/retry-extraction` | | 202 with the receipt; it is read again in the background |
| DELETE | `/api/receipts/:id` | | `{ deleted: true, id }`. 409 once a claim is submitted. |

Receipt `status`: `uploaded`, `extracting`, `needs_review`, `ready`, `checked`, `failed`.

Receipt `reliefStatus` (Smart Ledger): `confirmed` (has a receipt file and relief), `possible` (hand-added, no file yet, has relief), `not_relevant` (checked, no relief), or `null` before it is checked. Possible relief never uses up relief limits and is not counted in `reliefSen` or `estTaxSavedSen` totals.

## Claims and tax relief records

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/claims` | query `status` (comma list; default pending, submitted, paid, rejected), `channel` | `[{ id, receiptId, channel, benefitId, benefitName, memberName, amountSen, status, deadline, daysLeft, submittedAt, paidAt, rejectedReason, merchantName, receiptDate }]` |
| PATCH | `/api/claims/:id` | `{ status, rejectedReason? }` | the claim. Allowed: pending → submitted or cancelled; submitted → paid or rejected; rejected → pending (re-checks the receipt). Others: 409 `invalid_transition`. Submitting a claim from an entry with no receipt file: 409 `receipt_required`. |
| GET | `/api/tax-relief` | query `ya` | `[{ id, ya, poolCode, itemCode, memberId, amountSen, status, merchantName, receiptId }]` |
| PATCH | `/api/tax-relief/:id` | `{ status }` | the record. Allowed: planned → kept or cancelled; kept → filed or cancelled; filed → cancelled. |

## Money ledger (Home, Accounts and the money cards in Settings)

Everything is per profile. Money is integer sen; an account's amounts are in its own currency, and `base*` / `*Sen` totals across accounts are in the profile's base currency (MYR). A debt (credit card, outstanding balance) is a negative balance, so net assets is simply the sum.

**Accounts** (`type`: `cash`, `bank`, `card` with `cardKind` `credit`/`debit`, `savings`, `outstanding`, `prepaid`, `investment`)
- `GET /api/accounts?archived=1` -> `{ accounts: [{ id, name, type, cardKind, currency, openingSen, creditLimitSen, availableCreditSen, balanceSen, baseBalanceSen, isLiability, archived, color, note }], summary: { baseCurrency, assetsSen, liabilitiesSen, netSen } }`. Balance = opening + income - expenses - transfers out + transfers in.
- `POST /api/accounts` `{ name, type, cardKind?, currency?, openingSen?, creditLimitSen?, note? }`, `PATCH /api/accounts/:id` (same fields plus `archived`), `DELETE /api/accounts/:id` (409 `account_in_use` when it has transactions, recurring rules or instalments: archive it). A currency other than the base needs an entry under Currencies first (409 `unknown_currency`).

**Transactions** (`type`: `expense`, `income`, `transfer`)
- `GET /api/transactions?from=&to=&types=expense,income&categories=food,salary&accounts=1,2&groupId=&q=` -> `{ baseCurrency, items, totals: { incomeSen, expenseSen, netSen, count } }`, newest first. An item is `{ id: "t:12" | "r:5", kind: "transaction" | "receipt", type, date, amountSen, toAmountSen, category, note, accountId, accountName, accountCurrency, toAccountId, toAccountName, groupId, groupName, receiptId, recurringId, instalmentId }`. Receipts that have no transaction yet appear as `kind: "receipt"` expenses without an account.
- `POST /api/transactions` `{ type, date, amountSen, accountId, toAccountId?, toAmountSen?, categoryKey?, note?, groupId?, memberId? }` -> 201. A transfer needs `toAccountId`; between currencies the amount that arrives is `toAmountSen` or converted at the saved rates. The category is guessed from the note when left out; a category of the wrong kind is `400 category_kind`.
- `POST /api/transactions/from-receipt` `{ receiptId, accountId }` pays a receipt from an account (409 `already_linked`).
- `PATCH /api/transactions/:id` (`t:12` or `12`) and `DELETE /api/transactions/:id`.

**Categories, groups, currencies**
- `GET/POST /api/categories`, `PATCH/DELETE /api/categories/:id`: built-in ones can only be archived; one that is in use is 409 `category_in_use` (archive it). Custom keys look like `custom_pet_care`.
- `GET/POST /api/groups`, `PATCH/DELETE /api/groups/:id`: a group totals its transactions (`expenseSen`, `incomeSen`, `count`); deleting keeps the transactions.
- `GET /api/currencies`, `PUT /api/currencies/:code` `{ rateToBase }`, `DELETE /api/currencies/:code` (409 while an account uses it).

**Goals and budgets**
- `GET/POST /api/goals`, `PATCH/DELETE /api/goals/:id`: a goal may have an `accountId` (an account that holds money, not a debt) and returns `accountName`.
- `POST /api/goals/:id/contribute` `{ amountSen }` puts money away (negative takes it back). 409 `not_enough_in_account` when the account's free money (balance minus what its goals already hold) is not enough, 409 `below_zero` when taking back more than is saved.
- `GET/POST /api/budgets`, `DELETE /api/budgets/:category`: any of the profile's expense categories. `usedSen` is this month's spending in the base currency (ledger expenses plus unlinked receipts).

**Review** (Home totals and Insights)
- `GET /api/review?from=&to=&categories=&accounts=&bucket=day|week|month` -> `{ baseCurrency, from, to, days, bucket, incomeSen, expenseSen, netSen, count, avgPerDaySen, previous: { from, to, incomeSen, expenseSen }, expenseByCategory, incomeByCategory, byAccount, series: [{ start, expenseSen, incomeSen }], largest }`. Transfers are not counted. `bucket` defaults to day (up to 31 days), week (up to 124) or month. `previous` is the period of the same length just before.

**Recurring transactions and instalments**
- `GET/POST /api/recurring`, `PATCH/DELETE /api/recurring/:id` `{ type, amountSen, accountId, toAccountId?, categoryKey?, note?, frequency: weekly|monthly|yearly, startDate, endDate? }`. Nothing runs in the background: reading the ledger turns every occurrence up to today into a transaction once (a start date in the past adds the missed ones). A monthly rule on the 31st lands on the last day of shorter months. Deleting a rule keeps its transactions.
- `GET/POST /api/instalments`, `DELETE /api/instalments/:id` `{ name, totalSen, months (2-120), startDate, accountId, categoryKey? }`: one expense per month, the last one takes the rounding.

**Data and import**
- `GET /api/data/export` (JSON download), `GET /api/data/transactions.csv`, `POST /api/data/import` with an export (accounts and groups with the same name are reused; a transaction with the same date, type, amount, account and note is skipped).
- `POST /api/import/csv` (preview) and `POST /api/import/csv/confirm` `{ fileName, accountId?, rows }`: with an `accountId` the rows become expenses on that account.

## Dashboard

| Method | Path | Response |
|---|---|---|
| GET | `/api/balances` | `company`: per benefit (and per person where the limit is per person) `{ benefitId, name, scope, periodEnd, deadline, memberId, memberName, limitSen, pendingSen, submittedSen, paidSen, usedSen, remainingSen }`; `insurance`: `{ planName, policyYearStart, policyYearEnd, persons: [{ name, limitGroups, coInsurance }] }`; `tax`: `{ ya, pools: [{ poolCode, name, limitSen, usedSen, possibleSen, remainingSen, items }], reliefSen, possibleReliefSen, estTaxSavedSen, marginalTaxRatePercent, expenseDeadline, disclaimer }`. `usedSen`, `reliefSen` and `estTaxSavedSen` count confirmed relief only; `possibleSen` is relief from hand-added entries without a receipt. |
| GET | `/api/reminders` | `{ reminders: [{ id, type, severity (urgent, warning, info), title, detail, date, daysLeft, action: { label, href } }] }`, built only from data (claim deadlines, benefit year ends, relief deadlines) |
| GET | `/api/summary?year=2026` | `{ year, receiptsCount, totalSpentSen, insurancePaysSen, companyPaysSen, receivedSen, pendingClaimsSen, outOfPocketSen, reliefSen, estTaxSavedSen, possibleReliefSen, missingReceiptsCount, needsReviewCount }`. `reliefSen` and `estTaxSavedSen` are confirmed only; `possibleReliefSen` and `missingReceiptsCount` cover hand-added entries still waiting for their receipt. |
| GET | `/api/examples/receipts` | `{ examples: [{ id, title, url, fileName, thumbnailUrl, headline }] }` (the 12 example receipts) |
| GET | `/api/files/:id` | the stored file with its content type |

## Development

| Method | Path | Response |
|---|---|---|
| POST | `/api/dev/reset` | `{ status: "ok", reset: true }`: restores the seed data (5 family members, demo handbook and insurance, no receipts) and deletes uploaded files. Not mounted when `NODE_ENV=production`. |

## Example: the headline dental receipt

`POST /api/receipts/:id/confirm` for `01-dental-aina-rm480.png` (RM480: scaling and two fillings for Aina) after the demo handbook and policy are active. Insurance pays nothing (routine dental is excluded), the company pays its RM300 family dental limit, Aina pays RM180, and that RM180 is medical-expenses relief worth about RM34.20 at 19%.

The engine cites the policy clause once per line item; the web app shows each citation once.

```json
{
  "receiptId": 1,
  "checkVersion": 1,
  "checkedAt": "2026-12-05T00:55:06.538Z",
  "policyVersions": {
    "company": 3,
    "insurance": 4
  },
  "reliefYa": 2026,
  "order": [
    "insurance",
    "company",
    "tax"
  ],
  "totalSen": 48000,
  "insurancePaysSen": 0,
  "companyPaysSen": 30000,
  "outOfPocketSen": 18000,
  "reliefSen": 18000,
  "estTaxSavedSen": 3420,
  "channels": {
    "insurance": {
      "status": "not_covered",
      "amountSen": 0,
      "reason": "Routine dental treatment, scaling, fillings, extraction, orthodontics and dentures are excluded (only accidental dental is covered)",
      "citations": [
        {
          "documentId": "7fd169c324bef27e610a530a",
          "fileName": "MyHealth-Plus-Policy-Wording.pdf",
          "page": 2,
          "quote": "Routine dental treatment, scaling, fillings, extraction, orthodontics, dentures and any dental care, except Accidental Dental Treatment"
        },
        {
          "documentId": "7fd169c324bef27e610a530a",
          "fileName": "MyHealth-Plus-Policy-Wording.pdf",
          "page": 2,
          "quote": "Routine dental treatment, scaling, fillings, extraction, orthodontics, dentures and any dental care, except Accidental Dental Treatment"
        },
        {
          "documentId": "7fd169c324bef27e610a530a",
          "fileName": "MyHealth-Plus-Policy-Wording.pdf",
          "page": 2,
          "quote": "Routine dental treatment, scaling, fillings, extraction, orthodontics, dentures and any dental care, except Accidental Dental Treatment"
        },
        {
          "documentId": "7fd169c324bef27e610a530a",
          "fileName": "MyHealth-Plus-Policy-Wording.pdf",
          "page": 2,
          "quote": "Routine dental treatment, scaling, fillings, extraction, orthodontics, dentures and any dental care, except Accidental Dental Treatment"
        }
      ],
      "breakdown": {
        "eligibleSen": 0,
        "notCoveredSen": 48000,
        "excessSen": 0,
        "copaySen": 0,
        "coInsuranceSen": 0
      }
    },
    "company": {
      "status": "claimable",
      "amountSen": 30000,
      "reason": "Dental RM300.00 (limit reached)",
      "deadline": "2027-01-15",
      "daysLeft": 41,
      "perBenefit": [
        {
          "benefitId": "dental",
          "benefitName": "Dental",
          "amountSen": 30000,
          "limitSen": 30000,
          "remainingAfterSen": 0,
          "poolKey": "company:dental:family"
        }
      ],
      "citations": [
        {
          "documentId": "94ab48b94b2ffd0e67d16604",
          "fileName": "Acme-Employee-Handbook-2026-Section7.pdf",
          "page": 3,
          "quote": "RM300 per benefit year, family limit (shared by the employee and all dependants)."
        }
      ],
      "benefitId": "dental",
      "benefitName": "Dental",
      "limitSen": 30000,
      "remainingAfterSen": 0
    },
    "tax": {
      "status": "eligible",
      "reliefSen": 18000,
      "estTaxSavedSen": 3420,
      "reason": "Dental examination and treatment RM180.00",
      "items": [
        {
          "poolCode": "MEDICAL_SELF_FAMILY",
          "poolName": "Medical expenses (self, spouse, child)",
          "itemCode": "MED_DENTAL",
          "itemName": "Dental examination and treatment",
          "reliefSen": 18000,
          "poolRemainingAfterSen": 937000,
          "subRemainingAfterSen": 82000,
          "reason": "Dental examination and treatment, RM1,000.00 sub-limit within RM10,000.00 Medical expenses (self, spouse, child)"
        }
      ],
      "expenseDeadline": "2026-12-31",
      "filingNote": "Filing dates extrapolated from the YA2025 programme; LHDN publishes the YA2026 programme in early 2027. Keep receipts for 7 years.",
      "disclaimer": "Estimates for planning only, not tax advice. Figures for YA2026 were cross-checked across three Malaysian tax guides (luluinsure.my, swingvy.com, cukaimax.com, all reviewed Nov 2026); LHDN's own YA2026 relief page could not be read. Verify at hasil.gov.my before filing."
    }
  },
  "lineItems": [
    {
      "lineItemId": 1,
      "description": "Consultation",
      "expenseType": "dental_routine",
      "amountSen": 3000,
      "insuranceSen": 0,
      "companySen": 2093,
      "netSen": 907,
      "reliefSen": 907,
      "notes": [
        "Insurance: Routine dental treatment, scaling, fillings, extraction, orthodontics and dentures are excluded (only accidental dental is covered)",
        "Company: Dental pays up to its limit"
      ]
    },
    {
      "lineItemId": 2,
      "description": "Scaling & polishing",
      "expenseType": "dental_routine",
      "amountSen": 12000,
      "insuranceSen": 0,
      "companySen": 8372,
      "netSen": 3628,
      "reliefSen": 3628,
      "notes": [
        "Insurance: Routine dental treatment, scaling, fillings, extraction, orthodontics and dentures are excluded (only accidental dental is covered)",
        "Company: Dental pays up to its limit"
      ]
    },
    {
      "lineItemId": 3,
      "description": "Composite filling (36, 46)",
      "expenseType": "dental_routine",
      "amountSen": 28000,
      "insuranceSen": 0,
      "companySen": 19535,
      "netSen": 8465,
      "reliefSen": 8465,
      "notes": [
        "Insurance: Routine dental treatment, scaling, fillings, extraction, orthodontics and dentures are excluded (only accidental dental is covered)",
        "Company: Dental pays up to its limit"
      ]
    },
    {
      "lineItemId": 4,
      "description": "Periapical X-ray",
      "expenseType": "dental_routine",
      "amountSen": 5000,
      "insuranceSen": 0,
      "companySen": 0,
      "netSen": 5000,
      "reliefSen": 5000,
      "notes": [
        "Insurance: Routine dental treatment, scaling, fillings, extraction, orthodontics and dentures are excluded (only accidental dental is covered)",
        "Company: Dental limit is used up"
      ]
    }
  ],
  "needsReview": [],
  "disclaimer": "Estimates for planning only, not tax advice. Figures for YA2026 were cross-checked across three Malaysian tax guides (luluinsure.my, swingvy.com, cukaimax.com, all reviewed Nov 2026); LHDN's own YA2026 relief page could not be read. Verify at hasil.gov.my before filing."
}
```
