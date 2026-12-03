# ACI0485：W12切片C临床资格门禁实施合同任务

codex@host | 2026-10-21T13:06:28.744Z | DRAFT_DESIGN_ONLY

Parent exact f69954f237bca050871f04ac51a29d6f07ab873a; VR048403 PASS_SOFTWARE_SLICE_B_ONLY, new123/123 and static PASS. No real clinic adoption or clinical activation. Existing ACI0481 section3 sliceC is the dependency authority.

V1 W12/REQ-W12/KNOW-01/G1-03-A slice C per ACI0481 section3: code-grounded contract to require exact clinic ADOPTED and current platform eligibility before any L3/L4 candidate, on top of W13 same-version evidence binding. Design only; no business code or clinical activation in this job.

1. Inspect actual consuming routes/application/loaders/ports for L3/L4, W13 same-version binding, shared adoption store and current source eligibility. Name exact existing functions/fields and real wiring; distinguish metadata/L0/call/overlay from clinical suggestions, do not invent APIs or claim existing platform chunk ingestion.

2. Define smallest server-authoritative gate: trusted tenant+clinic, catalogKind+sourceId+versionId+raw hash matching an ADOPTED record, current authoritative platform eligibility and applicable clinic adoption scope. New versions not auto-adopted; another clinic not covered; revoked/rejected/pending/missing/expired/hash mismatch/source unavailable fail closed with typed abstention, not a guessed fallback.

3. Preserve0480 matching approved evidence version and deterministic Safety Engine, clinical source/derivative review, physician authority, patient-match/clinical confirmation, audit and manual-care degradation. Adoption is not permission to sign/prescribe/dispense; patient data never becomes shared knowledge. Do not silently reinterpret accepted reviewStatus/ready/clinicallyUsable or remove independent review.

4. Design coherent freshness/TOCTOU/read/audit semantics, scoped lookup and safe missing-database behavior using existing canonical stores; no default in-memory authoritative fallback, no cross-service privileged direct access, no new service/DB/dependency. Keep original pending operation recovery/CAS/idempotency history intact. If policy ambiguity remains, record precise alternatives and evidence; no convenient invented clinical policy.

5. Return minimal exact allowed-path proposal, API/typed abstention compatibility, domain vs adapter placement, any additive next migration only if evidenced necessary, rollout default/rollback preserving history. Keep software gates distinct from actual clinical enablement/release approvals; A/B software PASS are not whole V1 or clinic acceptance.

6. Specify tests proportionate to risk: same/different clinic and exact source version/hash/kind, status/expiry/revocation and changes between retrieval and use, audit/read failures and denial, unchanged manual/L0 workflows and fixed clinical safety suite, plus necessary real-PG/HTTP/browser evidence. No test weakening or old failed-run replay.

7. Only write the single new scope document; source/read-only ADR058 and ACI0481 snapshots in job are current authoritative direction context, even if old engineering clone lacks ADR058. No business/migrations/old docs/.agents/.cursor/AI locks/handoff edits, tests/type/lint/install/build/git/SQL/HTTP/service changes or stopping apps. Short Chinese actual findings/open questions then exit; Codex independently freezes scope before later code WorkItem.
