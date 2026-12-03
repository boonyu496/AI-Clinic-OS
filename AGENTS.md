# AI Clinic OS Repository Constitution

These rules apply to the entire repository. They are enforcement rules, not optional suggestions.

## Rule strength and precedence

- **MUST / MUST NOT** means a change cannot be called complete or merged unless the rule is satisfied.
- **SHOULD** means deviations require a documented reason.
- **NON-NEGOTIABLE** means the rule cannot be disabled by a feature flag, prompt, UI switch, provider setting, or ordinary administrator setting.
- For repository decisions, use this order: applicable law, regulatory duties, and patient safety; NON-NEGOTIABLE rules in this file; `BASELINE` documents and accepted ADRs; the master development plan; API/product/UI contracts; task-local implementation choices.
- `docs/README.md` is the documentation index and declares which documents are `BASELINE`, `DRAFT`, or `PLANNED`. Do not present a `DRAFT` decision as a verified platform fact.
- If a request would weaken data ownership, clinician confirmation, patient matching, tenant isolation, audit, privacy, posted-record immutability, or another safety boundary, stop and request explicit human review. Such a policy change belongs in a separate ADR/change, never as an incidental edit.

## Before changing code

1. Read this file, the relevant entries in `docs/README.md`, the target module README, existing tests, and applicable schemas, API contracts, and migrations.
2. Identify the system of record, responsible app/service, tenant and clinic scope, cross-system effects, permissions, audit requirements, and clinical-safety impact.
3. Define the smallest coherent change set and reuse existing contracts, components, and patterns.
4. For ambiguous medical, identity, permission, inventory-posting, financial-posting, privacy, or knowledge-licensing behavior, do not invent a convenient policy. Default to no automatic action, draft state, human confirmation, traceability, and preservation of the original record.

## Product boundary

- Optimize P0/P1 for a solo doctor or one doctor plus one nurse.
- Every feature, page, service, dependency, database table, queue, or workflow MUST explain how it saves time or prevents an error in a small clinic. If the target user would not use it routinely, it is not a default P0/P1 addition.
- Quick Visit is P0. Appointment, check-in, and queue are optional P1 entry paths and MUST NOT be required to create an Encounter.
- The home page and Doctor Workspace SHOULD keep frequent clinical actions within two interactions. Direct Visit is more prominent than appointment administration, and implementation terms such as FHIR, ERP, Integration, or Queue are not primary clinician navigation.
- Prefer an end-to-end vertical slice over many empty services or speculative scaffolds.
- Do not introduce Kubernetes, Kafka, a service mesh, a data lake, multi-cluster deployment, OpenSearch, Neo4j, or speculative microservices in P0. A measured need, accepted ADR, and operational plan are required before adding them.

## Data ownership and service boundaries

- Medplum/FHIR is the sole source of truth for clinical facts, including Patient, Encounter, Condition, Observation, AllergyIntolerance, MedicationRequest, DiagnosticReport, CarePlan, DocumentReference, Practitioner/PractitionerRole, Appointment, and clinician-confirmed clinical records.
- ERPNext/Marley is the sole source of truth for operational facts, including items, prices, warehouses/locations, batches, expiry, stock ledger and movements, purchasing, billing, payments, refunds, expenses, receivables, and closing records.
- The Knowledge Engine owns medical knowledge. It MUST NOT become a second patient record system. Patient data MUST NOT be persisted as public/shared chunks, embeddings, training data, or case knowledge without a separately authorized legal and governance process.
- AI drafts belong to the AI working layer until a clinician explicitly confirms them; confirmation creates or updates the appropriate formal clinical record.
- Medplum and ERPNext communicate only through `services/integration`. Frontends and unrelated services MUST NOT hold privileged platform credentials, access platform databases, or write across system boundaries.
- Cross-system identity uses explicit, tenant-scoped ID mappings. Names, phone numbers, and partial identity numbers are candidate evidence, never unique links.
- Shared packages contain contracts and reusable primitives, not privileged clients or business workflows. `packages/fhir` and `packages/erpnext` do not authorize arbitrary platform access.
- External ASR, LLM, embedding, reranking, messaging, and similar providers MUST be behind validated adapters/interfaces. Provider-specific branching must not leak through domain code.
- Do not modify or copy vendored third-party source into first-party code. Record upstream version, commit, license, and use in `third-party-reference/` and keep Medplum and ERPNext/Marley independently deployed.

## Architecture and code placement

- Start with product behavior and an API/schema contract, then define permission, domain rules, implementation, and tests.
- Keep route/controllers and UI components thin. Domain rules belong in domain/application modules; SQL, HTTP clients, queues, object storage, framework code, and provider SDKs belong in infrastructure adapters.
- Domain code MUST NOT depend on React, Fastify, database drivers, Redis clients, platform SDKs, or model-provider SDKs.
- Frontends use typed clients or feature API adapters and MUST NOT encode authoritative clinical, inventory, finance, matching, or permission rules in JSX.
- Organize frontend code by business feature. Reusable UI belongs in `packages/ui`; visual values belong in `packages/design-tokens`. Do not create a page-local design system.
- Prefer cohesive, domain-named modules over generic `utils`, `helpers`, `common`, `service`, or `types` dumping grounds. Split files when they mix transport, persistence, mapping, policy, audit, and presentation responsibilities.
- A new top-level directory, first-level service, database, message system, or privileged platform connection requires an ADR explaining need, ownership, API boundary, security and clinical impact, operations cost, migration, and rollback.

## Tenant isolation, authorization, and patient identity

- All first-party business data and mappings MUST be scoped by `tenant_id` and `clinic_id`; add `department_id` only where the domain requires it. Repository queries and uniqueness constraints MUST enforce the applicable scope.
- Never rely on frontend filtering, hidden buttons, a caller-provided tenant ID, or a role name alone. Server-side authorization considers tenant/clinic membership, action, resource and patient scope, record state, and required professional qualification.
- SOLO mode may allow a qualified doctor to complete all P0 daily operations, but it never delegates physician-only confirmation to a nurse or non-clinician administrator.
- Patient matching returns candidates, matching evidence, conflicts, and confidence only. A human MUST confirm the existing Patient before use or merge. Ambiguity must lead to selection or new-patient creation, not an automatic merge.
- Sensitive reads, exports, merges, and identity corrections require permission checks and audit. Bulk export MUST NOT become an unaudited "download all" path.

## Clinical and AI safety

- AI output is assistance, never a signed diagnosis, formal prescription, dispensing action, treatment order, or other formal medical act.
- L0 retrieval, L1 summaries, and L2 reminders may be generated automatically but remain informational. L3 candidate suggestions require evidence and clinician choice. L4 concrete diagnostic/treatment candidates require evidence, deterministic safety checks, and active clinician review. L5 formal medical acts MUST NOT be performed automatically.
- AI-generated clinical notes remain `DRAFT_AI_GENERATED` until an authorized clinician performs an explicit confirmation action. A generic page save MUST NOT silently convert a draft to `CLINICIAN_CONFIRMED`.
- Preserve the original AI draft, source transcript/evidence spans, uncertainty, version, clinician edits, confirmation actor, and confirmation timestamp.
- The Safety Engine is a deterministic, structured rule layer, not an LLM prompt. AI orchestration MUST NOT bypass it for L3/L4 output. At minimum, applicable checks include allergy, contraindication, interaction, duplicate therapy, age, pregnancy/lactation, hepatic/renal function, dose, route, frequency, duration, professional authority, and red-flag risk.
- Every clinical AI suggestion carries evidence provenance, knowledge snapshot/version, model/provider/version, prompt version, rule-engine version, input/output hashes, safety results, and the clinician's final action (`ACCEPTED`, `MODIFIED`, `REJECTED`, or `IGNORED`).
- The system MUST return a structured abstention when evidence is insufficient, sources conflict or are stale, patient context is incomplete, risk is too high, or the request exceeds allowed scope. Refusing to guess is correct behavior.
- Feature flags MUST NOT disable clinician prescription confirmation, clinical audit, human patient-match confirmation, evidence requirements, required Safety Engine checks, tenant isolation, authorization, or posted-record immutability.
- AI, ASR, or knowledge-service failure MUST NOT block manual charting, clinician prescribing, billing, or dispensing. The UI must show the unavailable/degraded state without fabricating results.

## Ambient recording and knowledge provenance

- Ambient recording is off by default, starts only through an explicit clinician action after the applicable notice/consent process, always shows recording state, and supports pause/stop without blocking care or penalizing refusal.
- Audio, transcript, and draft data require explicit lifecycle and audit metadata. Raw audio MUST NOT be retained indefinitely by default; use encrypted storage and a documented retention/expiry policy when retention is authorized.
- Extracted facts retain speaker/source span, timestamps where available, ASR and clinical confidence, and review status. Preserve uncertainty rather than completing or normalizing an uncertain statement into a false fact.
- Knowledge recommendations must trace through evidence ID, chunk/section, document version, original source, and page/chapter/paragraph where available. Keep official guidance, classics, school-specific views, internal material, and patient education distinguishable.
- AI summaries are not new primary sources. Do not discard superseded versions needed to reproduce prior AI output, publish unreviewed high-risk medical knowledge, or redistribute copyrighted source text without authorization.

## Audit, privacy, and secrets

- Audit is part of the feature, not a later add-on. Audit sensitive patient reads, clinical edits and confirmation, prescriptions, patient-match confirmation/merge, recording access, dispensing, stock changes, payments/refunds/expenses, permission changes, knowledge publication, exports, and clinical AI runs.
- Audit records are append-only and include, as applicable: actor and role; tenant and clinic; timestamp; resource/patient/encounter identifiers; action and result; reason; source/device metadata; before/after hashes or protected snapshot references; and `correlation_id`. Corrections append a new linked event rather than rewriting history.
- If a required audit write fails, a high-risk formal action MUST fail closed with a visible error. Audit access and export are themselves audited.
- Ordinary logs MUST NOT contain full clinical notes, identity numbers, access tokens, secrets, raw prescriptions, long transcripts, raw audio, or unredacted patient objects. Use a controlled diagnostic path for sensitive data.
- Structured logs include service, level, timestamp, operation, error code, `correlation_id`, trace ID when available, and tenant/clinic identifiers only when safe and necessary.
- Never commit `.env`, provider keys, privileged platform credentials, database passwords, tokens, or private keys. Commit `.env.example` with names and safe placeholders only. Production-capable paths use least privilege, managed secret lifecycles, TLS, and protected backups.

## Integration reliability and error handling

- Every request and asynchronous operation carries a `correlation_id`; failures are never silent. Validate request and external-provider responses as untrusted input and return a stable, typed error envelope without stack traces, SQL, secrets, or patient records.
- Every cross-system write MUST define a source event/operation ID, idempotency key, source and target identifiers, mapping version, sync status, retry state, last error, and correlation trace as applicable.
- Repeated events must be safely replayable. Design explicitly for timeout-after-success, duplicate delivery, out-of-order delivery, partial success, retry exhaustion, compensation, dead-letter/manual handling, and reconciliation.
- Distinguish validation, permission, not-found, conflict, external-dependency, safety-block, inventory, and integration failures. A blocking safety error must be prominent and MUST NOT degrade to a dismissible toast followed by execution.
- External-provider calls require schema validation, timeouts, mapped failures, and an appropriate retry/circuit/degradation policy. Provider failure must preserve the manual clinic workflow.

## Inventory and financial integrity

- Inventory quantities change only through stock movements, entries, reconciliation, or another auditable ERPNext transaction; never directly update a balance.
- Dispensing MUST NOT create negative stock unless an explicit, audited administrator policy enables it. It is not the P0 default.
- Batch-managed stock uses FEFO recommendations. Expired or quarantined stock cannot be normally dispensed.
- Drugs, services, expenses, payments, stock movements, and other records with business history MUST NOT be hard-deleted. Archive, deactivate, reverse, void, return, or adjust them with linked audit history.
- Inventory availability, location, and expiry may be shown during prescribing but MUST NOT influence clinical recommendations.
- Use decimal/minor-unit or platform-native amount semantics for money, never binary floating point. Drug unit conversions are explicit, centralized, tested, and distinguish purchasing, base-stock, and dispensing units.
- Persist timestamps with explicit timezone semantics; store audit time in UTC and display it in the clinic timezone.

## Database, dependencies, and compatibility

- Database changes require numbered/timestamped migrations with data impact described, historical rows handled, tenant scope preserved, and rollback supplied where practical. Do not create schema opportunistically at service startup.
- Once a migration has reached a shared branch or environment, do not rewrite it; add a corrective migration. Never delete migrations to repair local state.
- Before adding a dependency, check whether existing code suffices, maintenance and license health, transitive and security cost, P0 operational cost, and whether it is a dev-only dependency. Do not add a large framework for a small helper.
- Do not mix unrelated dependency-tree upgrades or framework major-version upgrades into a feature/fix. Preserve backward compatibility unless a breaking change is explicitly approved and documented.

## UI and operational resilience

- Use `packages/design-tokens` and `packages/ui`; do not invent per-page color, typography, radius, spacing, shadow, or component systems.
- AI drafts and clinician-confirmed content must be visually and semantically distinguishable. Evidence should be reachable in one interaction. Recording, degraded, blocked, expired, and low-confidence states must be explicit.
- Status MUST NOT be communicated by color alone; include text/icon semantics and keyboard-accessible interactions.
- Do not store long-lived sensitive patient data or privileged credentials in browser storage.
- Printing, notifications, AI, ASR, and knowledge retrieval are degradable capabilities. Their failure must not destroy saved work or block the core manual visit path.

## Testing and evaluation

- New behavior requires tests proportionate to risk. Use unit tests for policies/mappings/validation, integration tests for real boundaries, contract tests for API/FHIR/ERP/provider contracts, E2E for clinic workflows, recovery tests for retries and partial failures, and fixed clinical-safety regressions.
- The end-to-end P0 path is patient search/create -> Quick Visit -> Encounter -> note -> clinician-confirmed prescription -> billing -> dispensing -> stock deduction -> visit completion.
- Patient/Quick Visit tests include same-name people, duplicate/missing phone numbers, human confirmation, cross-tenant denial, duplicate idempotency keys, and Encounter creation without Appointment.
- Clinical-safety tests include allergy, pregnancy, children, older adults, hepatic/renal impairment, interactions, duplicate therapy, dose anomalies, contraindications, red flags, abstention, and proof that AI cannot sign or dispense.
- Inventory tests include multiple batches/locations, FEFO, explicit unit conversion, expiry/quarantine, cancellation/return/reversal, count adjustments, and negative-stock rejection. Financial tests cover full/partial payment, receivables, refunds, reversals, expenses, closing differences, and cross-day corrections where applicable.
- A Safety Engine change MUST run the fixed clinical-safety suite. A model, provider, prompt, retriever, or reranker change MUST compare relevant evidence recall, citation accuracy, unsupported-claim rate, safety recall, hallucination/abstention behavior, and clinician acceptance/modification metrics where data exists.
- Never delete, skip, weaken, or replace a failing test merely to make CI green. A mock/fake proves only the mocked contract; it is not third-party integration, E2E, or production verification.

## Documentation and ADRs

- Keep documentation synchronized with material code changes: architecture and ownership in `docs/01-*`/`docs/02-*`; FHIR and ERP models in `docs/03-*`/`docs/04-*`; integration/API changes in `docs/05-*`; knowledge/evidence in `docs/06-*`/`docs/08-*`; safety in `docs/07-*`; permissions/audit in `docs/09-*`/`docs/10-*`; testing/deployment in `docs/16-*`/`docs/15-*`.
- Cloud synthetic-test SSH, host split, and operator paths live in `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` (`DRAFT`, not production). Any AI MUST read it before logging into or changing `82.156.85.60` or `154.8.237.187`. Private keys MUST NOT be committed.
- An ADR is required for a new top-level service or database, a new message/search/graph/orchestration platform, a data-ownership change, a new direct platform connection, a tenant-model change, a breaking API, or a change to prescription confirmation, patient matching, audio retention, or knowledge isolation.
- ADRs state context, decision, alternatives, data-ownership impact, security impact, clinical-safety impact, operational cost, migration, and rollback.

## Change discipline and truthful delivery

### Accepted-version freeze and release inclusion (owner instruction, 2026-10-07)

- Final accepted candidates, tags, scoped behavior/contracts, evidence, rule/knowledge snapshots, and released artifacts MUST be immutable. A change MUST use an authorized WorkItem and a new reviewed successor version; preserve the original and link the successor. Shared files are not permanently uneditable, but accepted behavior MUST NOT change without this record.
- Every formal release MUST include all currently accepted mandatory functions in its approved scope, using the accepted version or an explicitly approved successor. Missing inclusion or version drift blocks completion of that release scope. Record any pending release with an owner, reason, and target batch; an AI MUST NOT silently omit or hide an accepted function.
- Build from a clean exact integrated candidate and bind a release manifest to source/tree, static asset hashes, actual runtime image/artifact hashes, migrations, non-secret configuration versions, knowledge/rule versions, approvals, and rollback evidence. MUST NOT overwrite old releases, build directly from a mixed dirty worktree, patch running dist without a governed successor, or reuse a stale source-revision as proof.
- Freeze does not waive patient-safety, independent review, clinical cosign, source licensing, or deployment authorization. Historical acceptance/runtime conflicts MUST be reconciled rather than relabeled as verified. Full operational rules and pending technical enforcement are in [ACI-0312-ACCEPTED-RELEASE-FREEZE-RULES.md](docs/governance/ACI-0312-ACCEPTED-RELEASE-FREEZE-RULES.md).

- Make the smallest safe change. Do not combine unrelated refactors, formatting, broad renames, or architecture changes with a feature/fix, and preserve user work already present in the worktree.
- Do not use destructive Git/file operations, overwrite `.env`, remove migrations, or bulk-delete user files without explicit authorization. Do not replace a surgical fix with a module rewrite unless the existing structure cannot be fixed safely and that conclusion is documented.
- Stubs may exist only when explicit, gated out of production, and tracked. A TODO, mock, static response, or permissive fallback MUST NOT masquerade as a production implementation for prescribing, allergy/safety, inventory, payment, audit, or another medical/operational core path.
- Report what changed, why it belongs there, data ownership and cross-system effects, permissions/audit/safety impact, migrations and API changes, tests actually run, tests not run with reasons, and remaining risks.
- Distinguish `IMPLEMENTED`, `TESTED`, `INTEGRATION-VERIFIED`, `E2E-VERIFIED`, and `PRODUCTION-READY`. Never claim a level for which there is no evidence.

## 多 AI 轮流开发（在岗锁与协作）

- 本项目由多个 AI 工具轮流开发（`copilot@host`、`codex@host`、`codex@vm`、`antigravity@host`），共用同一份工作树。协作总纲为 `docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`，所有工具专属指令文件只作入口指针，不重复定义规则。
- 本机新的隔离副本和缓存位置不在本文件展开。MUST 遵守协作总纲第 12 节和 `docs/governance/LOCAL-DEV-DISK-LAYOUT.md`。不得在 `C:\Temp` 或用户配置目录新建完整仓库副本。
- **一次只有一个 AI 在岗。** 开工前 MUST 读取根目录 `AI-ONDUTY.md`：状态为 `FREE`（或已按总纲第 2.1 节接管过期锁）才能修改代码；状态为 `ACTIVE` 且非本身份时，只做只读分析或停止，不并行修改同一工作树。
- 上岗后在 `AI-ONDUTY.md` 填写统一身份（`工具@主机`）、当前主线任务、允许修改路径、起始 SHA，并把状态改为 `ACTIVE`；离岗时改回 `FREE` 并写清下一步。
- 当前该做什么只能来自唯一真相链（`AI-ONDUTY.md` → 受控工单与交接 → `NEXT-TASK-ROADMAP.md` → 交付计划），任务须映射到交付计划工作包，MUST NOT 自行发明范围。
- 评审按风险分级：低风险自检 + CI；中/高风险由**其他 AI** 独立复审，且实施者 MUST NOT 对自己的候选做最终验收（详见总纲第 5 节，与本文件高风险主体分离要求一致）。

## 任务交接（长期执行）

- 开始接续既有任务前，MUST 先阅读仓库根目录 `AI-HANDOFF.md` 的最后一条交接记录；若系统临时目录存在 `ai-clinic-os-handoff.md`，再用它核对最新会话快照。
- 每条 `AI-HANDOFF.md` 记录 MUST 在开头标注执行 AI 的统一身份（`工具@主机`，如 `copilot@host`），以便识别改动来源。
- 每次任务完成或暂停时，MUST 在 `AI-HANDOFF.md` 末尾追加一条中文交接记录，不得覆盖或删除已有记录。即使本次只做检查、分析或文档修改，也必须记录。
- 同时 MUST 用中文覆盖系统临时目录的最新交接快照。本 Windows 工作区当前路径为 `C:\Temp\ai-clinic-os-handoff.md`；临时快照可以覆盖，但仓库长期日志只能追加。
- 每条交接保持简洁，并包含：更新时间与状态、任务目标、完成结果、变更文件、实际执行的检查及结果、数据归属/权限/审计/临床安全影响、阻塞或剩余风险、下一步明确动作、建议使用的技能。
- 已存在于计划、ADR、Issue、提交或差异中的内容只引用路径或链接，不重复粘贴。严禁记录密钥、凭据、访问令牌、真实患者身份信息或其他敏感数据。
- 交接记录只是连续性证据，MUST NOT 把没有证据的状态提升为 `IMPLEMENTED`、`TESTED`、`INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## Definition of done

A completed feature includes the applicable product behavior, UI/API contract, server-side permission checks, tenant scope, audit, validation, error and degraded states, migrations, idempotency, tests, security review notes, clinical-safety review notes, and updated documentation. No medical-core TODO/stub, secret exposure, sensitive ordinary logging, unexplained breaking change, or unverified completion claim may remain on the production path.
