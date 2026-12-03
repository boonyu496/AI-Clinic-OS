# ACI0483：W12药品说明书诊所纳入切片B合同任务

codex@host | 2026-10-21T10:16:18.754Z | DRAFT_DESIGN_ONLY

Parent exact 792aa9fac17011aa774f92a147a7d5b35b6fcd33; ACI0482/VR048204 only software sliceA PASS (17 UI + scoped prior core115/PG7); actual browser NOT RUN due automatic approval rejection. No full W12/V1 acceptance.

V1 W12/REQ-W12/KNOW-01/G1-03-A slice B: source-grounded implementation contract for explicit clinic physician adoption of an exact platform product-instruction version. Design only now; no business coding until Codex freezes successor scope.

1. Inspect existing canonical platform_drug_reference, platform_drug_instruction_version, eligibility history and source predicates. Name actual fields/interfaces and map referenceId/versionId/raw hash, not guessed APIs or caller readiness. Preserve clinicallyUsable/ready meanings and existing call/overlay behavior.

2. Extend the ACI0482 shared adoption primitive through an explicit governed successor, never silently edit frozen0081-0087 or accepted source validators. Describe additive next-number migration, exact constraints needing extension, historical PENDING/no ADOPT backfill, rollback retaining audit, and API/UI compatibility.

3. Bind same trusted tenant/clinic/qualified PHYSICIAN, immutable version/hash, applicability and audit; full CAS revision, actor/payload-bound idempotency and atomic decision/audit/receipt. Fresh platform eligibility at decision/replay, current=false after revocation/expiry. Preserve withdrawal while platform unavailable without aborted PostgreSQL transaction.

4. Reuse current catalog and pharmacy source UI only where source code supports it; define a thin typed adapter and minimal exact file set. Preserve immutable unknown operation identity after all non-authoritative errors, double-submit lock, manual care and L0 browsing.

5. No L3/L4 activation in slice B; clinicalSuggestionsEnabled remains false. Product adoption is distinct from source call/overlay, packaging/split facts, per-patient prescription/Safety/clinician confirmation and ERP/FHIR facts. No tenant private data becomes platform content.

6. Specify proportionate domain/API/UI/real-PG negative and recovery tests, source/version/hash/kind conflicts, cross-clinic/actor denial, expiry/revocation/replay, unknown commit then403/409 and audit failure. Keep old exact FAIL/PASS immutable; source licensing or physician approval must not be fabricated.

7. Only write the one new scope document. No business, migration, old docs, AI locks/handoff/.agents/.cursor edits; no tests/install/type/build/git/SQL/HTTP/services. Return source findings, minimal coherent scope and open technical questions for Codex, then exit.

Owner已授权持续V1工程，B来自ACI0481实施合同第3节既有后继；不是绕过A返修上限，A技术缺陷已通过newexact17项独立核。平台负责正规来源/版本/许可核证；诊所自审本诊所纳入，患者当次确认保留。新scope经Codex核源码冻结后才另发业务工单。
