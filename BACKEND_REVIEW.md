# JimatKu: remaining backend fixes

Reviewed: **6 December 2026**. Baseline: **`3a247aa`**.

## Current status

The project now has a much more complete backend: versioned handbook/insurance policies, image/PDF extraction, batch receipts, a deterministic line-item allocation engine, claim and relief state machines, shared limits, and Smart Ledger entries without receipts.

After restoring the declared dependencies, **all 133 backend tests and 10 frontend tests passed; both builds passed**. The earlier local HTTP restriction was resolved by running the backend suite with loopback permission. Initial missing-package/build errors were caused by stale local dependencies, not confirmed source defects.

However, additional checks reproduced **eight remaining issues**. The priorities below concern correctness of the implemented behavior, not verification of real insurance or LHDN policy. Application code was not changed during this review.

## 1. Accepted total mismatches can create claims larger than the receipt — P1

**Locations:** `server/src/services/receipts.ts:130–133`; `server/src/engine/runCheck.ts:15,35–39`; `server/src/engine/allocate.ts`.

The review form permits `totalMismatchAccepted: true`. This suppresses the total-versus-items review issue, but the engine allocates money against the original line-item amounts. It only clamps the final out-of-pocket number to zero; it does not enforce a receipt-level payout ceiling.

**Reproduced through the manual-entry handler and check service:**

- Receipt total: **RM100**.
- Dental line-item total: **RM1,000**.
- Accept the mismatch, then confirm.
- Result: **company pays RM300**, insurance RM0, out-of-pocket RM0.

The three amounts sum to RM300 on a RM100 receipt. A similar mismatch can arise from discounts, taxes, or incomplete extraction; accepting the discrepancy must not waive the financial invariant.

**Fix:** define how accepted differences affect allocatable line amounts. Either require reconciliation before confirming or explicitly distribute adjustments while preserving sen. Enforce `insurance + company + out-of-pocket = receipt total` at the engine/service boundary against the actual claim rows. Add tests for item totals both above and below the receipt total.

## 2. Reopening a rejected claim after an edit restores its obsolete amount — P1

**Location:** `server/src/routes/claims.ts:168–183`.

The endpoint commits `rejected → pending` first and only recomputes when the receipt status is `checked`. Editing the receipt changes it to `ready` or `needs_review`, so the old amount is restored without recalculation. The recomputation also occurs outside the transition transaction.

**Reproduced:**

1. Confirm a RM480 dental receipt: company claim RM300.
2. Submit, then reject the company claim.
3. Correct the receipt and its line item to **RM50**. Receipt status becomes `ready`.
4. Reopen the old rejected claim.

The endpoint returns 200 with an active **RM300 pending claim against the corrected RM50 receipt**. The entry has an attached file, so the submission guard does not prevent that stale claim being submitted again.

**Fix:** require a reviewable current receipt and recompute the reopened amount atomically with the state transition. Refuse reopening when the receipt needs review. If checking fails, roll back the transition. Retain the existing competing-claim guard and unique index.

## 3. New allocations can consume money already committed to the other channel — P1

**Locations:** `server/src/engine/runCheck.ts:15–31`; `server/src/engine/company.ts:84–102`; `server/src/engine/insurance.ts:75–84`; `server/src/services/checkReceipt.ts`.

Locked claims are applied only when their channel's turn is reached. With insurance first, a newly increased insurance allocation can consume the entire receipt before the engine reaches a submitted company claim. `Ledger.pay()` caps the ledger payment, but the committed database claim remains unchanged.

**Reproduced with the check service, stored claims, and policy-version activation:**

1. Confirm a panel GP receipt for **RM160**: insurance RM100, company RM60.
2. Submit the company RM60 claim.
3. Activate an insurance version increasing the GP per-visit cap to RM200.
4. Recheck the receipt.

The database holds **company RM60 submitted + insurance RM160 pending = RM220**. The result headline says company RM0 and insurance RM160, while the company channel card still reports RM60 locked.

**Fix:** reserve all committed reimbursements before allocating any mutable channel, regardless of coordination order. Preserve their item allocations or explicitly reconcile them. Assert that returned totals, channel amounts, line allocations, and active persisted claim amounts agree before committing. Test both coordination orders and policy changes after submission.

## 4. Attaching a “possible” entry with kept relief can exceed the confirmed tax cap — P1

**Locations:** `server/src/routes/claims.ts:240–267`; `server/src/routes/receipts.ts:444–469`; `server/src/services/checkReceipt.ts:101–108,135–138`; `server/src/engine/tax.ts:103–114`.

Smart Ledger correctly excludes entries without files from confirmed relief usage. However, their relief records can still be moved to `kept`/`filed`. Those records become locked. Attaching the file later recomputes the receipt but preserves its locked relief even if other confirmed receipts have since exhausted the cap.

**Reproduced:**

1. Create and confirm a book entry without a receipt for RM3,300. Company Flexi uses RM800; possible lifestyle relief reaches **RM2,500**.
2. Mark that possible relief `kept` without attaching a file.
3. Confirm another book receipt with a file for RM2,500. It receives the full **RM2,500** lifestyle relief because the first entry is still only possible.
4. Attach a file to the first entry.

The confirmed lifestyle balance becomes **RM5,000 used against a RM2,500 limit**.

**Fix:** prevent unsubstantiated possible relief from entering committed relief states, or define a promotion process that revalidates and reconciles the amount before locking it. File attachment and relief promotion must check the current shared/sub-limit inside the same transaction. Keep possible relief separate from confirmed usage as intended.

## 5. Resetting during extraction lets an old job overwrite a new entry — P1

**Locations:** `server/src/routes/dev.ts:7–9`; `server/src/scripts/reset.ts:22–32`; `server/src/ai/extractReceipt.ts:98–147`; `server/src/services/receipts.ts:190–224`.

Reset clears the database and uploads but does not stop or invalidate in-flight extraction work. Receipt IDs can be reused because the table uses an integer primary key. Extraction saves by receipt ID alone, without checking that the row still represents the same file/job.

**Reproduced with a deferred fake AI response:**

1. Start extracting old receipt ID 1.
2. Reset the disposable database and uploads while the AI response is pending.
3. Create a new manual book entry for **RM50**, which receives ID 1.
4. Complete the old AI response with the dental example.

The new entry is overwritten with **RM480, Taming Sari Dental Clinic**, extraction source `ai`.

**Fix:** coordinate reset with background jobs. Use a generation/job token and reject stale completions, or stop/drain work before allowing new entries. Verify the receipt's file/job identity and expected state when saving extraction. Apply the same cancellation/generation policy to policy-document jobs. Merely making receipt IDs monotonic would not fully solve stale work after reset.

## 6. Legacy database migration silently deletes existing data — P1 for upgrades

**Location:** `server/src/db/migrations.ts:5–13,264–273`.

Migration 2 automatically drops the legacy users, receipts, claims, and rule tables. This happens when opening an old unversioned database; it is not restricted to the explicit reset action. The previous startup failure has therefore become silent data loss.

**Reproduced:** populate a disposable database using the schema from commit `062f1c2`, including one receipt. Open it with the current database code. Receipt count changes from **1 to 0**.

**Fix:** migrate compatible data, or refuse startup with a clear legacy-schema message and an explicit backup/recreation path for disposable demo data. Do not perform an implicit destructive reset during normal startup. Add an upgrade fixture containing existing users, receipts, and claims.

## 7. The AI timeout stops at response headers, so receipt workers can hang — P1

**Locations:** `server/src/ai/ilmuClient.ts:118–132,136–151,214`; `server/src/ai/extractReceipt.ts:119–130,160–185`.

`callIlmu()` clears its abort timer as soon as `fetch()` returns headers. Reading the JSON/SSE body happens afterward. If the provider sends headers but stalls the body, there is no timeout for a receipt request. Three stalled responses can occupy all extraction workers indefinitely. Policy extraction has a separate outer ceiling, but receipt extraction does not.

**Reproduced with a fake provider:** configure `timeoutMs: 10`, return successful headers and an unfinished body. After more than 60 ms the request is still pending and its signal is not aborted. Completing the body then returns success after the supposed deadline.

**Fix:** keep cancellation active through body reading and validation, including repair calls and error-body reads. Ensure the complete operation has a bounded duration and releases a receipt queue slot on timeout. Test stalled response bodies, not only slow connections or headers.

## 8. Summary relief totals ignore cancelled relief records — P2

**Locations:** `server/src/routes/summary.ts:23–43`; `server/src/routes/claims.ts:262–266`; `server/src/services/balances.ts:119–130`.

The summary adds relief amounts from saved check JSON. Balances aggregate current non-cancelled relief records. A relief-state change does not update or invalidate the saved check, so the dashboard can show conflicting totals.

**Reproduced:** confirm a file-backed RM480 dental receipt, then cancel its RM180 relief record. Tax balances report **RM0 relief**, but the summary still reports **RM180** and retains its estimated tax saving.

**Fix:** derive current summary relief from the same authoritative records as balances, while retaining historical check snapshots separately. Make estimated tax savings use the same scope/rate rules across endpoints. Add a lifecycle test covering planned → kept/filed → cancelled.

## Documented limitations and further coverage

These are separate from the eight reproduced defects:

- `docs/DECISIONS.md` explicitly defers tracking hospital days across bills and applying deductibles. Keep these visible as limitations when policies contain those values.
- Other accepted policy fields also need an enforcement audit: `timeWindow` and `maxEventsLifetime`, for example, are represented in configs but are not enforced by the current insurance/company engines. Unsupported constraints should trigger review rather than appear fully implemented.
- Profile/member changes can affect eligibility. Add tests for rechecks after employment, relationship, date-of-birth, residency, or archive changes; do not assume the existing profile CRUD tests cover financial consequences.
- Live ILMU compatibility and real-world policy/tax accuracy were not verified. All AI calls made by the reproduction harnesses were fake; the regular test suite uses its own isolated environment.

## Verification and scope

| Check | Outcome |
|---|---|
| Backend build | Passed after dependency restoration. |
| Backend suite | **133/133 passed**, 25 files, with local loopback access. |
| Frontend suite | **10/10 passed**, 3 files. |
| Frontend build | Passed. |
| Additional checks | Reproduced all eight findings using disposable databases, real handlers/services, pure engine inputs, and controlled fake AI responses. |
| Transport limits | The additional handler checks bypassed multipart/HTTP middleware. The existing full backend suite exercised HTTP through Supertest. No browser session or live provider was used. |

The new failures are outside the existing suite's scenarios; passing it is not evidence that these cases work. Dependencies were restored from the existing manifests/lockfiles; no tracked package changes resulted. Reproduction databases/files were removed, no existing application database was reset, and application source was unchanged. Temporary reproduction harnesses were not retained.

## Suggested next implementation order

1. **Protect financial invariants:** findings 1–4. Test returned results and persisted active claims/reliefs together; checking only the displayed waterfall can hide over-allocation.
2. **Protect data across lifecycle changes:** findings 5–6. Prevent stale extraction completions and implicit legacy-data deletion.
3. **Bound AI work:** finding 7. Ensure a stalled body cannot block the entire receipt queue.
4. **Unify reporting:** finding 8, then audit supported policy constraints and eligibility changes.

Keep the current TypeScript/Express/SQLite architecture and single-user scope. The next work is closing state-transition and accounting gaps, not adding infrastructure or more endpoints.
