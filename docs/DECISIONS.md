# JimatKu decisions log

Choices made while building, newest first. When the build prompt was ambiguous,
the option that keeps money correct and data honest was chosen and recorded here.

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
- **`server/src/types.ts` was deleted**; old shared types are superseded by `config/policyTypes.ts` (copied verbatim from the build kit) plus the new domain tables.
- **AI status caching**: `/api/ai/status` caches `GET /models` reachability for 5 minutes and always returns 200, even when ILMU is unreachable.
