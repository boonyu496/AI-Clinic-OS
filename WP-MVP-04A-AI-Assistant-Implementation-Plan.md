# WP-MVP-04A AI 病历整理助手 Core MVP 实施计划

| 属性          | 决定                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 状态          | **APPROVED_FOR_SYNTHETIC_IMPLEMENTATION**                                                                                                                                      |
| 授权来源      | 项目负责人于 2026-08-21 的 WP-MVP-04A 架构放行                                                                                                                                 |
| 数据边界      | 仅合成、非患者数据；不得启用生产诊所或将真实患者数据发送给外部模型。                                                                                                           |
| 首个 Provider | DeepSeek；仅由 Integration 服务端 Adapter 调用。                                                                                                                               |
| 临床能力级别  | L1 病历事实整理；不生成诊断、处方、治疗或剂量建议。                                                                                                                            |
| 正式临床行为  | 不实现。AI Draft 和 Encounter Note Draft 均不是正式病历，`formalState` 始终为 `blocked`。                                                                                      |
| 先前计划关系  | 本计划仅取代 `AI_CLINIC_OS_STAGE02_WP03_A_IMPLEMENTATION_PLAN.md` 中“禁止真实 Provider”的狭窄限制；其 draft-only、精确 scope、人工复核、审计与人工工作流可降级不变量继续适用。 |

> **安全不变量：** DeepSeek 只能把合成的、经过服务端验证的输入转换为一份独立候选；它永远不能调用或写入 Note Draft、FHIR、处方、库存、收费或正式临床记录。只有被授权的医生在完成审核后，明确触发“应用到病历草稿”命令，服务端才使用医生确认的内容调用既有 Note Draft 保存用例。

## 1. 任务衔接与范围

本工作包与现有 Doctor Workspace、`EncounterNoteRepository`、`AuthorizationService` 和临床安全基线连续衔接。它不会引入 IAM 平台、RAG、知识库、Prompt 后台、多模型路由或任何生产数据外发平台。Patient、Encounter 和正式临床事实仍由 Medplum/FHIR 所有；AI 记录是 Integration working layer 的受控草稿和审计证据。[1] [2]

| WP-MVP-04A 纳入           | 必须实现的边界                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `AIProvider` Port         | Domain/Application 只依赖受限的结构化摘要契约，不引用 DeepSeek SDK、endpoint、Key 或 HTTP 类型。               |
| `DeepSeekProviderAdapter` | 使用服务端原生 `fetch` 调用官方 Chat Completions 契约；`DEEPSEEK_API_KEY` 仅由 `server.ts` 装配时读取。        |
| `AI_Run`                  | 保存 scope、Provider/model、Prompt 版本、输入/输出 HMAC hash、状态、correlation ID、耗时和最小错误分类。       |
| `AI_Draft`                | 保存一次不可变、严格 Schema 校验后的事实性候选；候选不能是 Note Draft 或正式病历。                             |
| `AI_Review_Event`         | 追加记录医生 `ACCEPTED`、`MODIFIED`、`REJECTED` 与 `APPLIED_TO_NOTE_DRAFT`；不存自由文本评论。                 |
| API / UI                  | 生成、读取、审核与显式应用；每一步先服务端授权、再 trusted Encounter 查找、再访问工作层或 Provider。           |
| 日志与报告                | Feature、Risk、Technical Debt、Decision Log 和 Implementation Report；普通日志不记录请求正文、模型正文或 Key。 |

| 明确排除                                         | 理由                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 真实患者数据、生产诊所开关、生产 provider 流量   | 未获数据外发/隐私/生产部署批准。配置在 `NODE_ENV=production` 时必须拒绝启用 AI synthetic provider。    |
| 自动诊断、处方、药物、剂量、治疗建议             | 超出 L1；Schema、Prompt、服务端检测、UI 和路由均应拒绝该类输出。                                       |
| RAG、证据检索、知识库、ASR、工具调用             | 不属于本 Core MVP；本版本记录 `knowledgeSnapshot=not_applicable_l1`、`ruleVersion=not_applicable_l1`。 |
| Prompt 后台、多 Provider 路由、诊所自带 Key 管理 | 后续独立工作包；本版本使用受控 `ai-note-structuring-v1` Prompt 常量，其版本会被每次 Run 固化。         |
| 直接修改正式病历                                 | 未实现 FHIR write；现有 Note Draft 仍为工作层草稿，且应用只在医生显式确认后发生。                      |

## 2. 最小架构与调用顺序

```mermaid
flowchart LR
  UI[Doctor Workspace] -->|authenticated API| R[AI Draft Route]
  R --> A[AuthorizationService]
  A --> G[ClinicalGateway: trusted Encounter]
  G --> S[AI Application Service]
  S --> P[Input policy + schema guard]
  P --> D[DeepSeekProviderAdapter]
  D --> X[DeepSeek API - synthetic only]
  S --> DB[(AI_Run / AI_Draft / AI_Review_Event)]
  DB --> R
  R --> UI
  UI -->|explicit review + apply| N[Existing EncounterNoteRepository]
  N --> ND[(Encounter Note Draft)]
```

`AuthorizationService` 必须在调用 `ClinicalGateway`、AI repository、Provider 或 Note Draft repository 之前返回 `ALLOW`。所有外部和浏览器内容均是不可信数据；客户端不得提交 tenant、clinic、patient、doctor、provider、model、prompt、审核人、正式状态或 Provider Key。

### 2.1 新权限动作

| Action                   | Resource    | 允许岗位 / 资格             | 用途                                                          |
| ------------------------ | ----------- | --------------------------- | ------------------------------------------------------------- |
| `AI_DRAFT_GENERATE`      | `ENCOUNTER` | `DOCTOR` + 有效 `PHYSICIAN` | 发起合成数据的 Provider 调用。                                |
| `AI_DRAFT_READ`          | `ENCOUNTER` | `DOCTOR` + 有效 `PHYSICIAN` | 查看当前 Encounter 下的 AI Draft。                            |
| `AI_DRAFT_REVIEW`        | `ENCOUNTER` | `DOCTOR` + 有效 `PHYSICIAN` | 接受、修改后接受或拒绝 AI Draft。                             |
| `AI_DRAFT_APPLY_TO_NOTE` | `ENCOUNTER` | `DOCTOR` + 有效 `PHYSICIAN` | 以明确医生命令将其审核后的内容写入既有**工作层** Note Draft。 |

每条 Action 都复用现有精确 `tenant_id`、`clinic_id`、Patient 与 Encounter scope。Action 未登记、主体缺失、资格失效、成员关系失效或 scope 不匹配时，一律 `403`，并且断言无 gateway/repository/provider 下游调用。

## 3. Provider 与密钥边界

`AIProvider` 是 Application Port；`DeepSeekProviderAdapter` 是 Infrastructure Adapter。没有 Key、未启用 synthetic 运行模式、非开发/测试环境或调用端点非法时，Adapter 不存在于运行时依赖图或返回稳定 `AI_PROVIDER_UNCONFIGURED`，绝不以 mock、缓存或静态结果伪造成功。

| 配置项                          | 允许值                                      | 约束                                                                        |
| ------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------- |
| `AI_SYNTHETIC_PROVIDER_ENABLED` | `true` / `false`，默认 `false`              | 只能与 `NODE_ENV=development` 或 `test` 组合；`production` 一律配置错误。   |
| `DEEPSEEK_API_KEY`              | 仅 server environment / Secret Manager 注入 | 不进入 `.env.example` 的值、Git、浏览器、数据库业务列、应用日志或错误响应。 |
| `DEEPSEEK_BASE_URL`             | HTTPS URL，默认官方 API 根地址              | 不接受 `http:`；仅用于服务端 Adapter。                                      |
| `DEEPSEEK_MODEL`                | 非空 allowlist 值，默认 `deepseek-chat`     | 每次 Run 持久化实际 model 字符串。                                          |
| `AI_PROVIDER_TIMEOUT_MS`        | 1,000–60,000，默认 15,000                   | 采用 `AbortSignal.timeout`；超时映射为 `TIMEOUT`。                          |

Adapter 使用 JSON 输出模式，并以服务端 System Prompt 明确限制：仅整理输入已给出的事实；未知信息留空或进入 `limitations`；不得生成诊断、疾病判断、处方、药物、剂量、治疗、随访建议或计划。DeepSeek 的官方 Chat Completions 文档要求 JSON 输出时同时在消息中明确要求 JSON，并指出 `finish_reason=length` 可导致不完整内容；本实现因此将非 `stop` 终止、无效 JSON、Schema 失败和禁止字段全部阻断为不可展示草稿。[3]

## 4. 数据模型与审计

迁移编号固定为本分支当前连续序列的 `0006_create_ai_draft_working_layer.sql`。它是加性迁移，不修改 `encounter_note_draft`、`clinical_audit_event`、FHIR 或 ERP 表，也不包含 destructive rollback。撤回策略为停用路由/Adapter 并保留受控审计证据，后续只允许 forward corrective migration。

| 表                | 最小字段                                                                                                                                                                                                                                                            | 不变量与索引                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_run`          | `id`、`tenant_id`、`clinic_id`、`patient_id`、`encounter_id`、`doctor_id`、`provider`、`model`、`prompt_version`、`request_hash`、`response_hash?`、`status`、`error_code?`、`correlation_id`、`idempotency_key_hash`、`created_at`、`completed_at?`、`latency_ms?` | 所有 scope 非空；`(tenant_id, clinic_id, idempotency_key_hash)` 唯一；只保存 HMAC hash，不保存原始输入或模型原文。                            |
| `ai_draft`        | `id`、`ai_run_id`、完整 scope、`schema_version`、`candidate_json`、`candidate_hash`、`source=DEEPSEEK`、`version=1`、`created_at`                                                                                                                                   | 一次成功 Run 至多一份 Draft；正文仅在精确 scope 且经授权的详情读取中返回；Draft 行不可通过更新改写。                                          |
| `ai_review_event` | `id`、`ai_draft_id`、完整 scope、`actor_id`、`actor_role`、`action`、`reason_code?`、`before_hash`、`after_hash?`、`resulting_note_id?`、`resulting_note_version?`、`resulting_note_hash?`、`correlation_id`、`created_at`                                          | 仅追加；同一 Draft/version 仅一个终态 review（`ACCEPTED`、`MODIFIED`、`REJECTED`）；应用另记 `APPLIED_TO_NOTE_DRAFT`，不能删除或覆写 review。 |
| `ai_audit_event`  | `id`、scope、actor、action、result、`ai_run_id?`、`ai_draft_id?`、`correlation_id`、`metadata_hash?`、`occurred_at`                                                                                                                                                 | append-only；仅保存 IDs、版本、hash、状态及最小错误分类；不得存 prompt、candidate、请求/响应或 Key。                                          |

`AI_Run` 满足审计基线要求，记录 Provider/model/Prompt/输入输出 hash、关联 ID 和医生最终处理。L1 不使用知识快照、Evidence ID 或 Safety Engine 结论时，明确写入 `not_applicable_l1`，不得伪称完成这些检查。[2] [4]

## 5. 输入、输出与临床安全契约

### 5.1 生成请求

`POST /v1/encounters/:encounterId/ai-drafts`

```json
{
  "syntheticNarrative": "Synthetic test only: patient reports cough for two days; no medication information provided."
}
```

请求体不得包含 patient/doctor/provider/model/prompt 字段。服务端仅在 `AI_SYNTHETIC_PROVIDER_ENABLED=true` 时接受，并对输入执行 synthetic-only sentinel 检查：所有可验证测试请求必须以 `Synthetic test only:` 开头；不满足时返回 `422 AI_SYNTHETIC_DATA_REQUIRED`。此机制不是生产脱敏解决方案，而是防止本阶段误将自由文本当作已获批数据外发的硬门禁。

### 5.2 AI 候选输出 Schema

```json
{
  "schemaVersion": "ai-note-draft-v1",
  "subjective": "string | null",
  "objective": "string | null",
  "limitations": ["string"]
}
```

Schema 使用 `strictObject`，没有 `assessment`、`diagnosis`、`medication`、`dose`、`treatment`、`plan`、`prescription`、`recommendation` 或 `riskScore` 字段。服务端对任意顶层禁用字段名、非 `stop` completion、无效 JSON、字段超长、HTML/script、模型输出中的显式诊疗指令标记进行拦截；拦截结果只生成失败的 `AI_Run` 与最小审计，**不会创建 `AI_Draft` 或调用 Note Draft repository**。

### 5.3 审核与应用

| Endpoint                                                                    | 必须条件                                                                                      | 行为                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/encounters/:encounterId/ai-drafts/:aiDraftId`                      | `AI_DRAFT_READ`；精确 scope                                                                   | 返回 Draft、`draftOnly: true`、`formalState: "blocked"`、运行元数据、审核摘要；不返回原始 provider 请求/响应。                                                                                                                 |
| `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/review`              | `AI_DRAFT_REVIEW`、`Idempotency-Key`、`expectedDraftVersion`                                  | 追加 `ACCEPTED`、`MODIFIED` 或 `REJECTED`。修改后的临床正文不写入 review event；只记录 hash 和原因代码。                                                                                                                       |
| `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/apply-to-note-draft` | 已 `ACCEPTED`/`MODIFIED`、`AI_DRAFT_APPLY_TO_NOTE`、`Idempotency-Key`、`expectedDraftVersion` | 医生明确提交的 Note Draft 结构通过既有 `noteDraftInputSchema` 校验后，调用既有 `EncounterNoteRepository.saveDraft`；原 AI `subjective/objective` 可作为 UI 预填候选，但 `assessment`/`plan` 始终由医生手工输入或保留现有内容。 |

“应用”不是 Provider 的副作用，也不是自动动作。Doctor Workspace 必须先显示候选、限制说明、审核状态与明确的 Draft-only 标识。医生只有完成审核并点击独立“应用到病历草稿”后，才能提交标准 Note Draft 表单；服务端随后记录 `APPLIED_TO_NOTE_DRAFT` 事件和 resulting note hash。该行为更新的是既有**工作层 Note Draft**，不是正式临床病历，也不创建 FHIR 资源。

## 6. 失败语义与用户体验

| 分类                   | AI Run 状态 / API 结果                                                    | UI 与手工流程                                           |
| ---------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------- |
| 未配置或未启用         | `503 AI_PROVIDER_UNCONFIGURED`                                            | 显示“AI 助手未配置”；手工 Note Draft 保持可读写。       |
| Provider 5xx/网络/限流 | `FAILED`；`503 AI_PROVIDER_UNAVAILABLE` 或 `429 AI_PROVIDER_RATE_LIMITED` | 显示可安全重试的降级状态；不展示缓存/伪造候选。         |
| 超时                   | `TIMEOUT`；`504 AI_PROVIDER_TIMEOUT`                                      | 显示超时并保留手工工作流。                              |
| JSON/Schema/禁止字段   | `INVALID_OUTPUT`；`422 AI_OUTPUT_BLOCKED`                                 | 显示安全阻断；不保存/展示候选。                         |
| 授权或范围失败         | `403 CLINICAL_ACCESS_FORBIDDEN`                                           | 前置拒绝，断言 Provider、Gateway、Repository 均未调用。 |
| 幂等冲突/审核冲突      | `409 IDEMPOTENCY_KEY_REUSED` 或 `409 AI_DRAFT_NOT_REVIEWABLE`             | 显示明确冲突；不能覆写历史审核或 Note Draft。           |

Doctor Workspace 复用现有设计令牌和组件，新增独立 `AI Assistant — Draft only` 面板，而非新页面。候选和手工 Note Draft 在语义、布局和文本标签上应清晰区分；所有状态必须有文字和键盘可达控件，不能只用颜色表达。

## 7. 实施文件清单与测试矩阵

| 层                  | 最小新增或修改文件                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Domain              | `domain/ai-draft.ts`、`domain/authorization-actions.ts`、授权测试。                                                            |
| Ports / Application | `ports/ai-provider.ts`、`ports/ai-draft-repository.ts`、`application/ai-draft-application-service.ts`。                        |
| Infrastructure      | `adapters/deepseek/deepseek-provider-adapter.ts`、`database/ai-draft-repository.ts`、各自测试。                                |
| Database            | `migrations/0006_create_ai_draft_working_layer.sql`。                                                                          |
| HTTP / composition  | `routes/ai-drafts.ts`、路由测试、`app.ts`、`server.ts`、`config.ts`、`.env.example`。                                          |
| Doctor Web          | `api/clinic-api.ts`、`App.tsx`、`App.test.tsx`、必要的现有 `styles.css`。                                                      |
| Governance          | 本计划、Feature/Risk/Technical Debt/Decision Logs、Implementation Report、`docs/05-*`、`docs/07-*`、`docs/10-*`、`docs/16-*`。 |

| 必测项目                     | 证据                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 真实 DeepSeek 调用           | 单独受控验证命令；仅在 `DEEPSEEK_API_KEY` 存在时以 synthetic sentinel 输入调用。密钥缺失时命令失败并说明不能宣称验证完成。      |
| Provider 失败、429、网络错误 | Adapter 单元测试使用受控 fetch fake；断言失败分类、无 Draft、最小审计。                                                         |
| Timeout                      | `AbortSignal`/受控延迟 fake；断言 `TIMEOUT`、稳定 504、手工保存不受影响。                                                       |
| 无效 JSON / 禁用字段         | Adapter 和应用服务测试；断言 `INVALID_OUTPUT`、不创建 Draft、无 Note Draft 写入。                                               |
| 医生拒绝                     | 精确 scope、终态 review、审计和重复/并发冲突测试。                                                                              |
| 医生修改后应用               | 显式 review 后使用既有 Note Draft 乐观版本保存；记录结果 hash，验证 `assessment`/`plan` 不是 AI 生成。                          |
| AI 不能直接写 Note           | 生成 API 测试中 spy `EncounterNoteRepository.saveDraft` 必须为零；仅 apply endpoint 在医生授权、review、显式 payload 后可调用。 |
| 隔离与回归                   | wrong tenant/clinic/Encounter、无资格、header override、重复 Idempotency-Key、现有 note-draft 和 workspace 回归。               |

## 8. 发布、提交与剩余风险

本版本只能标记为 `IMPLEMENTED`、`TESTED` 或 `INTEGRATION-VERIFIED`，并严格对应实际证据。没有运行时 Key 时，真实 DeepSeek 一项必须标记为未验证；在任何情况下都不得标记为 `PRODUCTION_READY`、真实患者数据已验证、生产诊所已启用或临床有效性已验证。

完成后将在隔离功能分支提交一个最小、可审查的变更集。提交前必须运行 Integration 和 Doctor Web 的定向测试、类型检查、定向 ESLint、生产构建、格式检查和可用的迁移验证；仓库既有的全局工具链问题将与本工作包错误分开报告。Feature、Risk、Technical Debt、Decision Log 与 Implementation Report 将明确数据归属、权限/审计、临床安全、未运行项目和架构审查待决项。

## References

[1]: docs/02-DATA-OWNERSHIP.md "AI Clinic OS 数据所有权基线"
[2]: docs/07-AI-CLINICAL-SAFETY.md "AI Clinic OS 临床安全基线"
[3]: https://api-docs.deepseek.com/api/create-chat-completion/ "DeepSeek Chat Completions API"
[4]: docs/10-AUDIT-SPEC.md "AI Clinic OS 审计规范"
