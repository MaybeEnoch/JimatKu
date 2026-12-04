# JimatKu decisions log

Choices made while building, newest first. When the build prompt was ambiguous,
the option that keeps money correct and data honest was chosen and recorded here.

## Part 1 — backend foundation (2026-12-04)

- **Express 4 wildcard routes**: the app registers `/api/*splat` (path-to-regexp v8 syntax) instead of `/api/*` for the 404 handler, because Express 4.21+ pulls in the new matcher.
- **`db` export is a Proxy** over the opened singleton so existing imports keep working; tests call `openDatabase()` explicitly with a temp path. `seedIfEmptyDb(db)` takes the DB handle so the reset script and tests share one code path.
- **Reset keeps one connection**: `resetDatabase()` wipes all rows in one transaction (children first), re-seeds, then clears the upload dir. No close/re-open dance — that was the old crash.
- **`rejected -> pending` re-open** currently restores the previous claim amount; the limit re-check hook (`limit_exceeded`) will be wired in Part 3 when the rule engine exists.
- **Claim `benefitName` is resolved by lookup** from the stored policy version config at read time; the policy version id is snapshotted on the claim so old claims keep pointing at the version that produced them.
- **`sniffMime` throws `badRequest("unsupported_file_type")` → HTTP 415** via the error middleware mapping (AppError status is used directly).
- **AI JSON retry**: on invalid JSON/schema failure the client retries once with a corrective user message; retryable HTTP statuses (429/500/503) get up to 2 backoff retries.
- **Money helpers**: `rmToSen` parses strings by splitting on the decimal point (no float multiplication); `percentOf` uses integer maths with round-half-up at 0.5 sen.
- **Tax marginal rate** is derived from the YA2026 tax bands in `lhdn-reliefs-ya2026.json` (RM85,000 chargeable income → 19%). No band data is hardcoded.
- **`server/src/types.ts` was deleted**; old shared types are superseded by `config/policyTypes.ts` (copied verbatim from the build kit) plus the new domain tables.
- **AI status caching**: `/api/ai/status` caches `GET /models` reachability for 5 minutes and always returns 200, even when ILMU is unreachable.
