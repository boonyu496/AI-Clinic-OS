# ACI-0250 MFA session timestamp contract repair

- Evidence time: 2026-09-20 21:53 +08:00
- Implementation principal: `codex@host`
- Classification: `NO_PATIENT_DATA`
- Status: `IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION / NOT_DEPLOYED`

## Authorized change

The owner authorized only the source repair for the `staff_session.issued_at` and successful-TOTP `mfa_verified_at` contract, plus regression tests. Deployment, live-row rewriting, MFA-policy relaxation, commit, push and self-acceptance remain outside this work item.

## Repair

1. `RegisterStaffSessionInput` now requires `issuedAt`.
2. The session route creates one server-side `issuedAt` value and passes that exact value as both `issuedAt` and, after successful TOTP, `mfaVerifiedAt`.
3. The PostgreSQL repository explicitly writes `issued_at` on insert and conflict update instead of relying on the later database default.
4. The existing fail-closed comparisons are unchanged: a verification time earlier than issue time remains rejected.

## TDD evidence

- RED: the route regression first failed because the repository call did not provide `issuedAt`.
- GREEN: the focused route suite passed after the route and repository input contract were updated.
- RED: the SQL contract test first failed with `issued_at was not explicitly persisted`.
- GREEN: the adapter contract test passed after `issued_at` was added to the explicit insert/upsert values.
- Bearer-policy regression proves `mfaVerifiedAt === issuedAt` is accepted for a confirmed enrollment.
- Cookie-resume regression proves the same equality is accepted for a confirmed TOTP session.

## Checks actually run

- Focused four-file regression set: `35 passed`, `11 skipped`.
- `pnpm --filter @ai-clinic/integration typecheck`: PASS.
- `pnpm --filter @ai-clinic/integration test`: `205 passed`, `14 skipped`; `1434 passed`, `36 skipped`.
- `pnpm --filter @ai-clinic/integration build`: PASS.
- Prettier and repository governance checks are recorded in the final handoff.

## Unverified boundaries

- Docker Engine was unavailable locally, so the real PostgreSQL-backed sub-suite remained skipped. The unskipped SQL adapter contract test validates explicit parameter persistence but is not a real PostgreSQL integration result.
- No deployment or live browser retry was authorized or performed. The clinical host still runs the prior code and protected P0 APIs remain blocked there.
- The owner later authorized exactly one local candidate commit. This evidence intentionally does not self-reference its containing commit hash; the exact candidate SHA is the commit containing this file and must be reported to the independent reviewer after creation.
- This evidence does not establish `INTEGRATION-VERIFIED`, `E2E-VERIFIED`, `CONTROLLED_PILOT_READY` or `PRODUCTION-READY`; `GO_LIVE_WITHHELD` remains active.
