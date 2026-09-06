# ACI-0118 Independent Review

- Reviewer principal: `cursor.cloud.independent-reviewer`
- Implementation principal: `unassigned.aci0118.executor` (no candidate author)
- Reviewed delivery SHA: `ddba97197a8b4e0bd994be866b05cc79148c62eb`
- Dual-AI T2 verdict: `REJECTED` (no implementation candidate)
- ValidationReport: `BLOCKED`
- Evidence grade claimed: none of `IMPLEMENTED` / `TESTED` / `INTEGRATION-VERIFIED` / `E2E-VERIFIED` / `PRODUCTION-READY`

This review does not modify product code. It does not authorize ASR implementation, real-provider connection, or merge.

## Queue contract under review

`DLV00-SUB-WORK-ITEM-QUEUE.md` defines ACI-0118 as:

- User problem: batch transcription adapter (ASR provider seam + fake) with timestamps and confidence
- Dependency: ACI-0117
- Allowed paths: `adapters/asr/**`, `ports/**`
- State-machine / seam budget: 1
- Human gate: ASR provider and data-processing-location authorization (D-03 class)

Delivery plan §6 additionally requires `finishAndTranscribe`, `getTranscript`, timestamps, ASR confidence, fail-closed provider adapter, and deletion of raw audio when a transcript is accepted or 24 hours elapse, whichever is earlier. Streaming ASR and automatic speaker diarization are out of ACI-0118 P0 scope.

## Verdict

ACI-0118 cannot be independently validated as an implementation candidate because **no candidate exists**. The delivery branch contains ACI-0117 recording-lifecycle code only. The required D-03 human gate is not recorded. ACI-0117 itself has no independent ValidationReport and was pushed directly onto `delivery/dlv00-clean-baseline`.

Safe default remains `STOP_NO_WRITE` for real ASR and for any claim that batch transcription is implemented.

## Findings

### F-0118-01 BLOCKER — no implementation candidate

| Check                                                                                                                     | Result     |
| ------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Feature branch `aci-0118-*` on origin                                                                                     | absent     |
| `services/integration/src/adapters/asr/**`                                                                                | absent     |
| ASR / transcript port                                                                                                     | absent     |
| `finishAndTranscribe` / `getTranscript` / `correctSpan` / `generateNoteDraft` / `TranscriptSegment` in first-party source | no matches |
| Pre-existing ACI-0118 work item / TaskRequest / ValidationReport                                                          | absent     |

There is no diff that can be scored against ACI-0118 acceptance criteria.

### F-0118-02 BLOCKER — D-03 human gate not recorded

Delivery plan D-03 requires a written decision on ASR/LLM or local processing, data location/protocol, model purpose, deletion/retention, cost, and degradation. No `.agents` or `docs` file named for D-03 exists.

Overdue effect of D-03 is: do not connect a real provider. A **fake-only, fail-closed seam** may later be authorized as construction/test code, similar to ACI-0117 encrypted test storage. That exception does **not** authorize:

- a real ASR provider
- sending audio or transcript off-box
- claiming `INTEGRATION-VERIFIED` against a vendor
- treating fake timestamps/confidence as clinical facts

### F-0118-03 BLOCKER — dependency ACI-0117 is not independently validated

`ddba971` (`feat(clinical-scribe): add consent-gated recording lifecycle`, author `codex@vm`) is on `delivery/dlv00-clean-baseline`. ADR-009 states the candidate is development/test scope and runtime recording remains locked until `GATE-ACI0117-RUNTIME-RECORDING`.

Missing for ACI-0117 at review time:

- `.agents/work-items/ACI-0117.json`
- independent ValidationReport
- Task handoff
- `AI-HANDOFF.md` entry in the same commit
- independent feature branch before delivery write

Dual-AI and multi-AI rules require another principal to review a high-risk candidate before treating it as a validated baseline. This review of ACI-0118 does not fill that ACI-0117 gap.

### F-0118-04 HIGH — ACI-0117 does not yet expose the ACI-0118 seam

Inspected: application service, audio storage port, routes, migration `0012_create_clinical_scribe_session.sql`.

| Planned ACI-0118 hook                              | Current ACI-0117 fact                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Read encrypted audio for batch ASR                 | Storage port only `checkReady` / `createEncryptedSessionContainer` / `deleteSessionContainer`; no authorized read/decrypt |
| `finishAndTranscribe` after STOP                   | STOP is a recording transition only; no transcription job, idempotency key, or adapter call                               |
| Persist timestamped segments + confidence          | No transcript table, segment schema, or DTO                                                                               |
| Accept transcript → delete audio earlier than 24h  | ADR-009 requires this; no accept-transcript action or deletion trigger exists                                             |
| Provider timeout / schema validation / kill switch | No ASR port, so no fail-closed real-provider path                                                                         |

ACI-0118 implementation will need a new port and likely a migration. It must not reuse the Deepseek LLM adapter as an ASR provider.

### F-0118-05 PASS — no ASR scope leak inside ACI-0117

ACI-0117 explicitly excludes microphone upload, ASR, LLM, speaker identification, and note-draft generation. Doctor Web only shows consent-gated recording controls. This is correct: ACI-0118 was not silently implemented under another ID.

### F-0118-06 INFO — current workspace `main` is not the review baseline

Origin `main` remains `8a84107` (ACI-0106-era). The live delivery line is `delivery/dlv00-clean-baseline`. Reviewers and executors must not review ACI-0118 against `main`.

## Acceptance criteria (queue + plan) vs evidence

| Criterion                                                  | Result                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| ASR provider seam + fake adapter                           | `NOT_EVIDENCED`                                                 |
| Timestamps on transcript segments                          | `NOT_EVIDENCED`                                                 |
| ASR confidence on segments                                 | `NOT_EVIDENCED`                                                 |
| Uncertainty preserved; no guessed speaker/content          | `NOT_EVIDENCED`                                                 |
| Provider failure does not block manual charting            | `NOT_EVIDENCED` for ASR; manual visit path exists independently |
| Accept-transcript deletes audio (ADR-009)                  | `NOT_EVIDENCED`                                                 |
| Tenant/clinic/Encounter scope; no browser-supplied patient | `NOT_EVIDENCED` for ASR; recording routes already scoped        |
| Ordinary logs without raw audio/long transcript            | `NOT_EVIDENCED` for ASR                                         |
| D-03 authorization                                         | `FAIL` (missing)                                                |
| Independent review of ACI-0117                             | `FAIL` (missing)                                                |

## What a later ACI-0118 candidate must include

1. Independent branch off delivery; do not push delivery directly.
2. TaskRequest with `adapters/asr/**` and the specific ports/migrations actually required; keep speaker labeling and AI note draft in ACI-0119.
3. Fake ASR adapter returning synthetic timestamps + confidence; real provider remains fail-closed until D-03.
4. Explicit accept-transcript deletion using the ACI-0117 storage delete path, audited, fail-closed on delete failure.
5. Tests: fake success, provider timeout, invalid schema, low confidence, missing audio, cross-tenant deny, idempotent replay, log redaction, deletion-on-accept.
6. Independent ValidationReport by a principal other than the implementer.

## Commands run

See `ACI-0118-review-inventory.md`. Product `pnpm test` / typecheck / full `pnpm verify` were not used as ACI-0118 evidence because there is no ACI-0118 code under test. Governance validators are recorded in the ValidationReport after this registration is written.
