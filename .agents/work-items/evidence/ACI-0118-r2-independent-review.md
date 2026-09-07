# ACI-0118 Independent Review R2

- Reviewer: `cursor.cloud.independent-reviewer`
- Implementation principal observed: `codex.host` (`65f707a` byline `codex@host`)
- Candidate SHA: `65f707a89388a2a7befee52eb69dc8322e484236`
- Dual-AI T2: `CHANGES_REQUIRED` for acceptance; seam-only `CONDITIONAL_PASS`
- Prior PR #1: closed unmerged by `boonyu496` after the “no candidate” review. That close does not accept or reject this later SHA.

This review does not modify product code and does not authorize real ASR, runtime recording, or treating transcripts as clinical facts.

## What changed after PR #1

`codex@host` pushed `feat(clinical-scribe): add locked batch ASR seam` directly to `delivery/dlv00-clean-baseline`. The first review (`ddba971`, no `adapters/asr`) is obsolete as a snapshot, not as a process finding: D-03, ACI-0117 independent validation, and no-direct-delivery-push remain open.

## Scope scored

Queue ACI-0118 allowed paths: `adapters/asr/**`, `ports/**`. The commit stays inside that envelope plus docs. Persistence, speaker labeling, and note drafts belong to ACI-0119.

## Findings

### F-0118R2-01 PASS — provider seam + fake + timestamps/confidence

Port `AsrBatchTranscriptionProvider` returns ordered segments with `startMs`/`endMs`, `confidence` in 0..1, and explicit uncertainty. Fake adapter is `SYNTHETIC_TEST_ONLY`. Validated wrapper treats Provider output as untrusted. Unit tests (18) re-run PASS on this machine.

### F-0118R2-02 PASS — real provider remain fail-closed

`RuntimeLockedAsrBatchTranscriptionProvider` always throws `ASR_UNAVAILABLE` with `manualWorkflowRequired`. Docs state there is no real adapter, route, or production capability until D-03. No ASR symbols in `app.ts` or Doctor Web.

### F-0118R2-03 PASS — no vendor leak / no raw audio in the seam

Input is scope + storage object ref + duration + MIME + correlation id. Errors use a single Chinese manual-workflow message. Unknown delegate errors map to `ASR_UNAVAILABLE` without the inner message.

### F-0118R2-04 CONDITIONAL — ADR-009 accept-transcript deletion absent

ADR-009 requires ACI-0118 to delete audio when a transcript is accepted, earlier than 24h. This SHA has no accept action, no audio read, and no call into ACI-0117 `deleteSessionContainer`. Allowed-path split explains why application wiring is missing; it does **not** discharge ADR-009. Residual must be an explicit follow-up before claiming the P0 scribe path.

### F-0118R2-05 CONDITIONAL — not a batch transcription workflow

`finishAndTranscribe` / `getTranscript` / persistence / UI are absent. Fake ignores input and never reads audio. Accurate claim: **locked contract seam**, not `TESTED` transcription, not `INTEGRATION-VERIFIED`.

### F-0118R2-06 FAIL (process) — direct delivery write; no Task/handoff

Candidate is on the protected delivery line without a feature branch, TaskRequest, AgentOutput, or handoff. Independent review happened after the write. Do not treat delivery presence as acceptance.

### F-0118R2-07 FAIL (gate) — D-03 still missing

No D-03 record. Correct behavior is to keep the lock. Connecting a vendor on this SHA would be a safety regression.

### F-0118R2-08 INFO — test gaps (non-blocking for seam)

- “reverse timestamps” fixture uses `endMs: -1`, caught by `positive()` rather than start>=end.
- Wrapper does not enforce its own timeout.
- No composition-root test that production wiring uses the locked adapter (because there is no composition root).

### F-0118R2-09 INFO — GitHub `agent-governance` red on inherited `fast-uri` audit

PR #2 job `34074152935` fails at `pnpm audit --prod --audit-level=high` (`fast-uri` via Fastify). Governance validators already PASS. Same audit stopped PR #1. This review does not pin dependencies.

## Acceptance vs queue

| Criterion                              | Result                                |
| -------------------------------------- | ------------------------------------- |
| ASR provider seam + fake               | PASS (test-only fake; runtime locked) |
| Timestamps                             | PASS through validator                |
| Confidence                             | PASS through validator                |
| Uncertainty preserved                  | PASS                                  |
| Manual workflow on failure             | PASS at seam; unwired                 |
| D-03                                   | FAIL / PENDING                        |
| Accept-transcript audio deletion       | NOT_EVIDENCED                         |
| Tenant/Encounter authorization at HTTP | NOT_EVIDENCED (no route)              |

## Verdict

`CONDITIONAL_PASS` for the locked seam only. Do not merge additional ASR capability, do not enable runtime transcription, and do not mark ACI-0118 DONE until:

1. Implementer AgentOutput + handoff exist for `65f707a` (or a successor SHA).
2. D-03 is decided, or fake-only + lock remains the documented default.
3. A follow-up task owns ADR-009 deletion and authorized `finishAndTranscribe` wiring without a real vendor.
4. ACI-0117 has an independent ValidationReport.

Owner close of PR #1 is recorded. This R2 does not reopen it.
