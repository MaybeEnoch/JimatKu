# JimatKu decisions log

Choices made while building, newest first. When the build prompt was ambiguous,
the option that keeps money correct and data honest was chosen and recorded here.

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
- **`rejected -> pending` re-open** currently restores the previous claim amount; the limit re-check hook (`limit_exceeded`) will be wired in Part 3 when the rule engine exists.
- **Claim `benefitName` is resolved by lookup** from the stored policy version config at read time; the policy version id is snapshotted on the claim so old claims keep pointing at the version that produced them.
- **`sniffMime` throws a 415 `unsupported_file_type`** `AppError`; the error middleware uses the AppError status directly.
- **AI JSON retry**: on invalid JSON/schema failure the client retries once with a corrective user message; retryable HTTP statuses (429/500/503) get up to 2 backoff retries.
- **Money helpers**: `rmToSen` parses strings by splitting on the decimal point (no float multiplication); `percentOf` uses integer maths with round-half-up at 0.5 sen.
- **Tax marginal rate** is derived from the YA2026 tax bands in `lhdn-reliefs-ya2026.json` (RM85,000 chargeable income → 19%). No band data is hardcoded.
- **`server/src/types.ts` was deleted**; old shared types are superseded by `config/policyTypes.ts` (copied verbatim from the build kit) plus the new domain tables.
- **AI status caching**: `/api/ai/status` caches `GET /models` reachability for 5 minutes and always returns 200, even when ILMU is unreachable.
