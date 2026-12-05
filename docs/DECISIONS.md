# JimatKu decisions log

Choices made while building, newest first. When the build prompt was ambiguous,
the option that keeps money correct and data honest was chosen and recorded here.

## Smart Ledger backend (2026-12-05)

- **"Possible" vs "confirmed" is derived from `receipts.file_id`**, not stored: an entry with a receipt file is confirmed, a hand-added one without is possible. One source of truth, nothing to keep in sync when a receipt is attached.
- **Possible relief does not use up relief limits** (`buildUsage` excludes it), so a forgotten hand-added entry never shrinks the relief of a real receipt. It is reported separately as `possibleSen` / `possibleReliefSen`, and tax saved counts confirmed relief only.
- **Company and insurance claims from a possible entry still count against their limits** (unchanged), but cannot be submitted until the receipt is attached (409 `receipt_required`): HR and the insurer need the receipt.
- **Attaching a receipt keeps the typed fields** and does not re-read the file with ILMU AI; the photo is the evidence. A cross-check of the typed amounts against the photo can come later.
- **Quick add reuses PATCH**: `POST /api/receipts/manual` accepts the same fields, applied in the same transaction as the insert, so a bad field leaves no half-made entry.

## Part 5 — demo reliability, smoke test and docs (2026-12-05)

- **The smoke test reads expected numbers from `server/src/config/defaults/example-receipts.json`**, the same file the offline fallback uses, so there is one source of truth for the expected results.
- **`npm run smoke` resets the target server's data** (step 1 of the spec). It defaults to `http://localhost:4000`; point `JIMATKU_URL` at a throwaway server to keep your data.
- **Tests for "key set, network down"** set a fake key before importing any source module (`test/demo.unreachable.test.ts`), because `config/env.ts` reads the environment once at import.
- **The reset test checks `POST /api/dev/reset`**: `resetDatabase()` only resets rows; uploads are cleared by `clearUploads()`, which the endpoint and `npm run reset` both call.
- **Ages** (child age limits for company benefits and relief items) are measured on the receipt date, not on 1 January. For the demo family the result is the same (Farah is 4 all year).
- **Skills courses** default to the LIFESTYLE relief pool; the relief table note says the user can move them on the review screen.
- **The tonsillectomy is not a serious disease** for the medical relief: tonsillitis is not on LHDN's list, so receipt 12 gets no relief (insurance pays most of it anyway).
- **Tax saved** is relief × the marginal rate only (rounded down to the sen); rebates and the progressive bands below the marginal one are ignored. The UI calls it an estimate.
- **Engine citations repeat once per line item** in the API (see `docs/API.md`); the web app shows each citation once rather than changing the engine output late in the build.

### Backend review coverage

Every defect from the backend review has a regression test:

| Finding | Test |
|---|---|
| Re-check duplicated claims | `checks.idempotency.test.ts` |
| Rejected claims subtracted from the limit | `regression.review.test.ts` (rejected claim frees its limit), `checks.idempotency.test.ts` (re-open) |
| Stale results after edits | `checks.edit.test.ts` |
| Prior-year usage counted this year | `checks.period.test.ts` |
| Three channels paying the same amount | `regression.review.test.ts` (insurance + company + you = total for all 12 examples) |
| Shared relief limits | `engine.sequence.test.ts` (laptop then bookstore share Flexi and the lifestyle pool) |
| Invalid dates, null amounts | `checks.validation.test.ts` |
| Unknown file given a made-up result | `demo.fallback.test.ts`, `policies.test.ts` |
| Reset crash | `reset.test.ts` (twice in a row), `demo.fallback.test.ts` (uploads deleted) |
| Submitted or rejected claims hidden | `claims.test.ts`, `regression.review.test.ts` |
| Profile save wiping members | `profile.test.ts` |
| File paths leaked in responses | `files.test.ts`, `regression.review.test.ts` (13 endpoints scanned) |

The v1 regression file on the teammates' branch tested the v1 API (`/api/receipts/:id/check` with whole-ringgit amounts); its cases map onto the tests above rather than being copied.

## Part 4 — frontend (2026-12-05)

- **Layout follows the team's redesigned UI** (from `origin/main`): sticky header, a centred column (60% of the screen width on large screens) and the floating bottom-pill navigation on every screen size. Tabs: Snap (home), Dashboard, Receipts, Account. The handbook, insurance and profile pages sit under Account, each with a back link. The spec's desktop sidebar was dropped to match the team design.
- **Single-column pages**: the result page and the review form stack the document above the details, because a side column does not fit the 60% layout. Dashboard balance cards stack, each with a two-column grid of rows.
- **Colours per channel**: insurance sky, company emerald, tax violet, you pay slate, used for the waterfall, cards, chips and balance bars.
- **The legacy RM180 dental image is hidden from the example gallery** (only `/examples/` files are listed) but its offline result still works.
- **Expense type picker is a native `<select>` with option groups**, not a searchable combobox: no extra dependency and it works well on phones.
- **The Snap page keeps its batch in a module-level cache**, so going to a receipt and back keeps the cards (a demo reset clears it).
- **Activate dialog lists the real changes**: saving a draft returns `diffVsActive`, and Activate saves first so validation errors show before the dialog.
- **The Vite proxy target can be changed** with `JIMATKU_API_URL`, so a second API can run on another port during testing.
- **Reminders show three at a time** with "Show more", so the dashboard does not open with a long list.

## Part 3 — receipts, three-channel engine, balances and reminders (2026-12-05)

- **Schema change is migration 4**: the spec says "Migration 3", but migration 3 already adds `extraction_jobs.progress` (Part 2). Migration 4 adds the receipt pipeline columns (`sha256`, `file_name`, `stage`, `progress`, `error_code`, `error_message`, `user_edited_fields`, `pre_approval_confirmed`, `total_mismatch_accepted`, `warnings_acknowledged`) and the claim columns `insured_share_sen` and `month_key`.
- **One active claim per receipt, channel and benefit** (unique index on `(receipt_id, channel, COALESCE(benefit_id,''))` for pending/submitted/paid), replacing the Part 1 one-per-channel index: a receipt that splits across two company benefits needs two claims.
- **The relief table schema keeps every item field** (`excludedExpenseTypes`, `needsReviewExpenseTypes`, `relationships`, `requires`, `childMaxAge`, `seriousDiseaseList`, `conditions`); the Part 1 schema was stripping them, so the tax engine could not see them.
- **The engine is pure**: `runCheck(input)` takes the receipt, member, configs, relief table, profile, today and a usage snapshot, and returns the result plus the claims and relief records to save. All database reads happen in `services/checkReceipt.ts`; the save runs in one immediate transaction.
- **Pending claims are updated in place** (same id) on a re-check; claims no longer produced are cancelled. Submitted/paid claims and kept/filed reliefs are locked and never recomputed, and their amounts still count against the pools.
- **Allocation across line items** uses the largest-remainder method, so the sen always add up to the amount paid.
- **One insurance hospitalisation claim per receipt**: all hospital-bill items collapse into a single claim with benefit id `hospitalisation`. Insurance pools are per insured member.
- **Co-insurance used so far** is the sum of `insured_share_sen` on earlier hospitalisation claims in the policy year.
- **`maxDaysPerYear` is applied per bill**; days used across bills are not tracked yet. The deductible is not applied (the demo plan has none).
- **Waiting periods for specified illnesses** match the diagnosis against the illness list on words of 5 or more letters (ignoring generic words such as "surgery" or "disease").
- **A visit counts as panel only when every item is flagged `panelProvider`**; otherwise the non-panel co-payment applies.
- **`deadline_passed` applies to insurance as well as company**: a claim past its window is shown but not paid and not saved as a claim.
- **The frequency window** ("once every 2 years") is measured in benefit years, counting back from the start of the current one.
- **Receipt status**: `needs_review` when the patient, date or items are missing, an item's confidence is below 0.7 or the overall confidence below 0.8, the total does not match the items (and was not accepted), the document type is not a receipt, warnings are not acknowledged, or pre-approval is needed. The offline-demo warning and the "Items add up to" warning (handled by the mismatch flag) do not block. Saving the review form sets the overall confidence to 1.
- **`acknowledgeWarnings` on PATCH** clears the warnings check without deleting the warnings, so they stay visible on the receipt.
- **`POST /api/receipts/manual`** creates a blank receipt for manual entry (no file), so a receipt can be added when ILMU AI is down.
- **Receipt fallback matches by SHA-256** against `example-receipts.json` (13 files including the legacy RM180 dental receipt) when `DEMO_FALLBACK` is on and the AI call fails; the receipt gets the "Offline demo result" warning.
- **At most 3 receipts are read at once**; `extractionIdle()` lets tests and scripts wait for the queue. Receipts left mid-read by a restart are marked failed on start-up.
- **Patient matching** normalises names (drops BIN/BINTI/A/L/A/P and punctuation) and accepts an exact match, or a unique first-name match plus one more shared word. Non-medical receipts with no printed patient default to the user.
- **Reminders are built only from data**: claim deadlines, benefit year ends, the relief table's expense deadline and filing dates. Nothing is hardcoded.
- **Re-opening a rejected claim re-checks the receipt** (when it is checked), so the pending amount fits the pool room left at that time. If the receipt was re-checked after the rejection and a newer claim already covers the same benefit, re-opening gives 409 `claim_exists`.

## Part 2 — policy documents, extraction and editor API (2026-12-05)

- **Extraction jobs run in-process** (`setImmediate`) and write `stage`/`progress` to `extraction_jobs` (migration 3 adds `progress`). Jobs left `queued`/`running` by a server restart are failed on startup with `interrupted`, so a crash cannot block a page with a permanent 409.
- **Five-minute ceiling per extraction**: streamed replies have no fetch timeout once headers arrive, so the job races a 5-minute timer and fails with `ai_timeout`.
- **ILMU error codes are read from the JSON body** (`{ error: { code } }`), falling back to the `x-ilmu-error-code` header; `image.pdf_pages_exceeded` maps to `pdf_too_many_pages`.
- **Attachments follow the document list order**: images carry no names, so the system prompt lists documents in precedence order and says the attachments are in the same order.
- **Normalisation never guesses a rule**: it only fills empty lists and provenance. A missing limit, date or name stays missing, fails validation and shows up as a highlighted field in the editor (the draft is still saved).
- **Citations are matched by document id or exact file name**; anything else is dropped and the group's confidence is capped at 0.5.
- **The diff ignores documents, citations, confidence and `userEdited`**, and compares list items by id (or employment type / kind / name), so re-reading the same documents gives an empty diff.
- **`userEdited` is marked per group** (a benefit, an exclusion, claim rules, eligibility, dependants) by comparing the saved draft with what was stored before the edit.
- **Demo fallback matches by SHA-256**, so renamed demo files still work; the bundled citations are re-pointed at the uploaded document ids. Every uploaded file must be a demo file, otherwise the job fails with the AI error.
- **Insurance prompt** adds one rule beyond the spec: list benefit items the plan does not cover as `enabled:false` (the counterpart of company rule 8).
- **Activating a version** recounts receipts with pending claims under the old version (`pendingReceiptsAffected`); archived versions can be re-activated (rollback).
- **Paths resolve from the repo root, not the working directory**: `server/.env`, `JIMATKU_DB_PATH` and `JIMATKU_UPLOAD_DIR` now work the same whether the server starts from `server/` or the repo root. Tests set their temp paths in `test/setup-env.ts` before any module loads and never read `server/.env`, so a real key cannot leak into a test run.

## Part 1 — backend foundation (2026-12-04)

- **404 for unknown API routes** is `app.use("/api", ...)` registered after every router, which needs no wildcard syntax.
- **`db` export is a Proxy** over the opened singleton so existing imports keep working; tests point it at a temp folder through `test/setup-env.ts`. `seedIfEmptyDb(db)` takes the DB handle so the reset script and tests share one code path.
- **Reset keeps one connection**: `resetDatabase()` wipes all rows in one transaction (children first) and re-seeds; both `npm run reset` and `POST /api/dev/reset` then clear the upload dir. No close/re-open dance — that was the old crash.
- **`rejected -> pending` re-open** restores the claim and, since Part 3, re-checks the receipt so the amount fits the pool room left.
- **Claim `benefitName` is resolved by lookup** from the stored policy version config at read time; the policy version id is snapshotted on the claim so old claims keep pointing at the version that produced them.
- **`sniffMime` throws a 415 `unsupported_file_type`** `AppError`; the error middleware uses the AppError status directly.
- **AI JSON retry**: on invalid JSON/schema failure the client retries once with a corrective user message; retryable HTTP statuses (429/500/503) get up to 2 backoff retries.
- **Money helpers**: `rmToSen` parses strings by splitting on the decimal point (no float multiplication); `percentOf` uses integer maths with round-half-up at 0.5 sen.
- **Tax marginal rate** is derived from the YA2026 tax bands in `lhdn-reliefs-ya2026.json` (RM85,000 chargeable income → 19%). No band data is hardcoded.
- **`server/src/types.ts` was deleted**; old shared types are superseded by `config/policyTypes.ts` plus the new domain tables.
- **AI status caching**: `/api/ai/status` caches `GET /models` reachability for 5 minutes and always returns 200, even when ILMU is unreachable.
