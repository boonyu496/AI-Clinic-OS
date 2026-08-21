# AI Clinic OS — Stage 02 WP-03

# AI Working Layer Architecture Implementation Plan

- **Status:** `DRAFT_FOR_ARCHITECTURE_REVIEW`
- **Predecessor:** WP-02 Clinical Note Draft Workflow
- **Purpose:** Define a safe, auditable AI working layer for clinical decision support.
- **Implementation in this phase:** Architecture planning only
- **Production AI deployment:** Prohibited
- **Real patient data:** Prohibited

> 本计划只定义 AI Working Layer 的数据边界、生命周期、证据、provenance、检索、医生复核、uncertainty、ASR future boundary、安全、审计、测试、回滚和非目标。未经架构批准，不修改代码、不接入外部生产 LLM、不使用真实患者数据、不进行生产激活。

## Executive assessment

WP-02 已完成受范围保护的 Clinical Note Draft foundation：草稿可保存、恢复、处理版本冲突，并明确 `Draft != Final`、`formalState: blocked` 和最小 manual provenance。当前 AI Working Layer 尚未形成生产能力；现有系统不能把 AI 输出当作正式诊断、正式处方、签署病历或发药事实。

WP-03 的目标是为**AI 作为 decision support**建立可验证的工作层边界。AI 输入只能来自经患者/Encounter 范围保护的最小临时上下文和经过批准的知识证据；AI 输出只能生成带证据、不确定性和 provenance 的工作层草稿。医生仍是最终临床决策者，任何正式临床记录确认、签署、处方执行和发药都需要独立批准的后续能力。

## 1. Current clinical workflow after WP-02

当前受控流程为：

```text
Synthetic patient candidate search
  -> explicit human patient confirmation
  -> scoped Encounter
  -> Note Draft save/restore/version conflict handling
  -> explicit draft boundary: not_submitted / formal blocked
  -> future AI Working Layer assistance
  -> doctor review/edit decision
  -> formal clinical action remains separately blocked
```

| 能力               | WP-02 后状态                                | WP-03 影响                                                      |
| ------------------ | ------------------------------------------- | --------------------------------------------------------------- |
| Patient matching   | 候选排序 + 人工确认                         | AI 不得自动确认、合并或重建 Patient identity                    |
| Encounter          | Direct Visit 与 scope protection 已存在     | AI invocation 必须绑定已确认 Patient/Encounter 和 trusted scope |
| Note Draft         | save/restore/version/provenance foundation  | AI 只能创建或建议更新 working draft，不能发布 formal record     |
| Diagnosis Draft    | Draft 概念存在，formal confirmation blocked | AI 只能提供候选/摘要/风险提示，不能创建 confirmed diagnosis     |
| Prescription Draft | 结构校验部分存在，安全为 `NOT_AVAILABLE`    | AI 不得签署、执行、发药或声称安全通过                           |
| Review boundary    | `not_submitted` / `blocked` 显式表达        | AI output 进入 reviewable draft，需保留 doctor action           |
| Audit              | draft save/view 的最小审计基础              | AI invocation、evidence、输出、医生处理和错误需可审计           |
| FHIR ownership     | Medplum/FHIR 为正式临床事实 owner           | AI working layer 不成为第二 Patient/clinical record system      |

WP-02 的 browser E2E 未闭环不应被 AI 能力掩盖。AI Working Layer 规划必须允许 manual workflow 在 AI 不可用时继续运行；AI failure 不能破坏已保存草稿或阻塞正常人工诊疗。[1]

## 2. AI integration boundary

AI 必须通过 Integration 内部定义的 validated adapter/interface 接入，provider-specific branching 不得泄漏到 domain code。调用边界应保持：

```text
Authorized request
  -> server-side principal and exact tenant/clinic/patient/encounter scope
  -> minimum clinical context assembly
  -> approved knowledge retrieval / Evidence Pack
  -> validated AI adapter
  -> schema validation and safety policy gate
  -> AI Working Artifact (draft only)
  -> Doctor Workspace review/edit
  -> formal clinical action remains separately blocked
```

| 边界             | 允许                                                            | 禁止                                                          |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------------- |
| Request trust    | 使用 server-side principal、资源 scope、人工确认状态            | 使用 client role/scope、browser state、自由文本 permission    |
| Clinical context | 单次调用的最小、目的限定、可追溯上下文                          | 将患者数据写入公共知识库、embedding、训练集或共享 case memory |
| Knowledge        | 仅检索 approved/published、带 metadata 的 evidence pack         | 无 metadata 单一向量库、未经授权材料、患者资料作为 RAG 文档   |
| Model adapter    | schema、timeout、错误映射、provider-neutral contract            | 在业务域中直接分支 provider SDK 或把 provider claim 当权限    |
| Output           | structured assistance、draft、evidence、uncertainty、abstention | 自动诊断、自动处方、自动签署、自动发药或 silent write         |
| Persistence      | working artifact、hash、provenance、audit                       | 第二套正式 Patient/Encounter/Condition record                 |
| Authorization    | `AuthorizationService` 最终作 action ALLOW/DENY                 | AI 结果、模型 confidence 或 IdP claim 覆盖授权                |

AI working layer 可以保存受控输出，但不得拥有 Medplum/FHIR 的 privileged write credential；正式 clinical facts 仍只由相应的临床服务和明确的 clinician-confirmed action 写入。[2]

## 3. AI input/output data ownership

### Input ownership and minimization

Patient、Encounter、临床草稿和 clinician-confirmed clinical facts 的权威归属不变。每次 AI 调用只构造**目的限定的最小临时上下文**：目标 action、confirmed patient/encounter references、必要的当前草稿片段、必要的结构化临床上下文和 evidence references。调用结束后不得把完整患者对象、raw transcript、原始音频、身份证件或超出目的的数据写入共享 AI memory、knowledge chunk、embedding 或训练数据。[3]

| 数据                              | Owner                                         | AI working layer 处理                                                     |
| --------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------- |
| Patient/Encounter/正式临床事实    | Medplum/FHIR                                  | 只读最小必要字段；不复制为 AI 主档                                        |
| Draft note/diagnosis/prescription | AI working layer / Integration draft boundary | 生成/更新 draft artifact，保留 scope、版本和 provenance                   |
| Knowledge documents/chunks        | Knowledge Engine                              | 只使用 approved/published source；保存 evidence reference，不复制患者数据 |
| Model request/response            | AI provider adapter + governed working layer  | schema-validated、最小化、短期/受控保留；不得成为训练或公共 case memory   |
| AI audit/provenance               | 独立审计/working-layer boundary               | 记录 hash、model/provider、prompt/rule/knowledge versions、actor/action   |
| IAM principal/scope               | Integration IAM                               | 只由 trusted resolver/AuthorizationService 提供；AI 不创建或修改          |
| Inventory/billing/dispense        | ERPNext/Marley                                | AI 不读写业务事实，不影响库存、费用或支付                                 |

任何新的数据 owner、跨系统复制、数据驻留、保留期限、provider training use 或 support access 都必须另行进行治理与架构审批。

## 4. AI draft generation lifecycle

建议 AI working artifact 采用与 WP-02 draft 对齐但不等同于正式临床记录的生命周期：

```text
REQUESTED
  -> CONTEXT_ASSEMBLED
  -> EVIDENCE_ATTACHED
  -> GENERATING
  -> GENERATED_DRAFT
      -> DOCTOR_REVIEW
          -> ACCEPTED_AS_WORKING_EDIT / MODIFIED / REJECTED / IGNORED
      -> RETURNED_FOR_CLARIFICATION
  -> ABSTAINED / FAILED / EXPIRED
```

| 状态                       | 含义                                       | 临床效果                         |
| -------------------------- | ------------------------------------------ | -------------------------------- |
| `REQUESTED`                | 已通过 scope/AuthZ 的 AI 请求              | 不产生临床事实                   |
| `CONTEXT_ASSEMBLED`        | 最小输入已冻结并 hash                      | 不代表输入完整或正确             |
| `EVIDENCE_ATTACHED`        | Evidence Pack 已绑定                       | 证据可审阅但不等于结论正确       |
| `GENERATING`               | adapter 正在处理                           | 不可用于授权或 formal write      |
| `GENERATED_DRAFT`          | schema-valid 的 AI assistance              | 只能进入 working draft/review    |
| `DOCTOR_REVIEW`            | 医生查看、编辑或核对                       | 不等于接受或签署                 |
| `ACCEPTED_AS_WORKING_EDIT` | 医生接受为工作层编辑                       | 仍不是 formal clinical record    |
| `MODIFIED`                 | 医生修改后保留 AI provenance               | 修改内容和原始输出都可追溯       |
| `REJECTED` / `IGNORED`     | 医生不采用                                 | 保留原因/动作，不能删除证据      |
| `ABSTAINED`                | 证据不足、风险或不确定性过高               | 不生成确定性临床建议             |
| `FAILED`                   | provider、schema、timeout 或安全 gate 失败 | 保留人工 workflow；显示 degraded |
| `EXPIRED`                  | 超过 artifact/context 有效期               | 不可直接复用或隐式恢复为 active  |

AI artifact 的状态变更必须由服务端控制并绑定 artifact version、patient/encounter scope 和 actor。Autosave、刷新恢复或模型重试不得将 `GENERATED_DRAFT` 变为 accepted/final。

## 5. Evidence and provenance requirements

### Evidence Pack

每次需要临床建议或摘要的 AI 调用必须明确是否需要 evidence。Evidence Pack 应包含 source ID、source type/domain、版本、发布状态、生效时间、检索过滤条件、引用片段或 locator、规则/知识快照、检索时间和 ranking/selection rationale。官方临床规范、药物官方资料、经典原文、现代解释、流派观点和诊所内部材料必须在存储、检索、输出和 UI 中可区分。[3]

Evidence 不得通过“有引用”伪装为充分证据。若来源冲突、过期、未发布、授权不明、scope 不匹配或检索为空，AI 必须 abstain 或明确显示 evidence insufficient。

### Provenance

| Provenance 类别 | 必需字段                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Request         | request ID、correlation ID、actor、tenant/clinic、patient/encounter scope、目的                |
| Input           | input artifact IDs、draft version、context hash、字段最小化摘要、创建时间                      |
| Model           | provider adapter、model ID/version、temperature/decoding policy（适用时）、runtime version     |
| Prompt/policy   | prompt template version、system policy version、clinical safety policy version                 |
| Knowledge       | knowledge domain、source IDs、document/chunk versions、publication state、snapshot ID          |
| Rules           | deterministic safety/rule version、tool result IDs、retrieval parameters                       |
| Output          | output schema/version、output hash、artifact version、created/expired time                     |
| Uncertainty     | confidence/uncertainty representation、missing context、abstention reason、contradiction flags |
| Doctor action   | `ACCEPTED` / `MODIFIED` / `REJECTED` / `IGNORED`、actor、time、target version、reason          |
| Formal boundary | explicit `DRAFT_ONLY` / `FORMAL_BLOCKED` marker；不得写成 confirmed fact                       |

原始 prompt、raw sensitive input、raw transcript、完整患者对象和完整模型响应的保留、调阅与脱敏必须由单独数据治理决定；普通日志只保留 safe error code、hash、IDs 和 correlation ID。

## 6. Knowledge retrieval boundary

Knowledge Engine 是医学知识 owner，不得成为第二患者记录系统。WP-03 只允许使用经过批准的检索接口，不实现大规模知识摄取或生产 RAG。检索必须采用 metadata filters、关键词/向量混合策略和 Evidence Pack；不得使用无 metadata 的单一向量库。[3]

| 检索门             | 必须检查                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source approval    | `APPROVED/PUBLISHED`，来源、版权/授权、版本和生效状态完整                                                                                                |
| Domain separation  | `KB-OFFICIAL-CLINICAL`、`KB-DRUG-OFFICIAL`、`KB-TCM-OFFICIAL`、`KB-TCM-CLASSICS`、`KB-TCM-NIHAIXIA`、`KB-CLINIC-INTERNAL`、`KB-PATIENT-EDUCATION` 不混淆 |
| Purpose            | 当前 AI action 与知识域匹配；patient education 不直接成为诊疗依据                                                                                        |
| Freshness          | source/version/effectiveAt 可验证；superseded/revoked 不作为当前证据                                                                                     |
| Licensing          | 未授权现代版权材料不全文展示或分发                                                                                                                       |
| Patient separation | 患者数据不进入 public/shared chunk、embedding、training 或 case memory                                                                                   |
| Evidence output    | 每条引用可回溯；检索失败或冲突导致 abstain/clarification                                                                                                 |
| Authorization      | 知识访问和导出也在 server-side scope 与审计下                                                                                                            |

库存、批次、价格、可用性和过期信息可以作为业务显示，但不得影响 AI 的临床建议；药品安全检查必须由独立确定性 Safety Engine 提供，不能交给 LLM 单独决定。[2]

## 7. Doctor review workflow

医生复核必须是 AI Working Layer 的核心而非事后装饰：

```text
AI GENERATED_DRAFT
  -> evidence and uncertainty visible in one interaction
  -> doctor reviews source and output
  -> doctor accepts as working edit / modifies / rejects / ignores
  -> draft version increments and provenance links original output
  -> formal action remains separately authorized and blocked
```

| 复核要求           | 设计原则                                                                 |
| ------------------ | ------------------------------------------------------------------------ |
| Visibility         | AI 与 manual draft 明确区分；状态不能只靠颜色表达                        |
| Evidence access    | 医生应在一次交互内看到 evidence source/version/locator                   |
| Uncertainty        | 缺上下文、冲突、低置信度、abstain 原因明确显示                           |
| Editability        | 医生可修改 working draft；修改不删除原 AI output                         |
| Decision ownership | 医生 action 是 accepted/modified/rejected/ignored，不由 AI 模拟确认      |
| Versioning         | doctor action 绑定具体 artifact/draft version；内容变化使旧 review 失效  |
| Safety             | 正式 diagnosis、prescription、sign、dispense 仍 blocked/独立 gate        |
| Failure            | AI/ASR/knowledge 故障不阻塞人工 workflow，显示 degraded 并可继续手工保存 |
| Accessibility      | 键盘可达、文字状态和语义标签，不以颜色单独传达状态                       |

在医生未明确采取 action 前，AI 输出必须保持 `DRAFT_ONLY`。即使医生接受为 working edit，也不等同于正式病历、正式诊断或正式处方确认。

## 8. AI uncertainty and abstention design

AI 必须将“不知道”作为一等结果。abstention 不是空白错误，而是结构化、可审计且可指导下一步的安全输出：

| 触发条件                                    | 输出                                                              |
| ------------------------------------------- | ----------------------------------------------------------------- |
| Patient/Encounter 未人工确认或 scope 不完整 | `SAFETY_BLOCKED`，要求人工确认/补齐范围                           |
| 关键临床上下文缺失                          | `INSUFFICIENT_CONTEXT`，列出缺失字段但不猜测                      |
| Evidence 为空、冲突、过期或授权不明         | `EVIDENCE_INSUFFICIENT` / `EVIDENCE_CONFLICT`                     |
| 输出无法通过 schema/clinical policy         | `OUTPUT_INVALID`，不保存可误解的 draft                            |
| 不确定性超过批准阈值                        | `ABSTAINED`，显示原因与人工替代路径                               |
| Provider timeout/outage                     | `AI_DEGRADED`，人工 workflow 继续                                 |
| 触发高风险药物/红旗规则                     | `SAFETY_NOT_AVAILABLE` 或 future Safety Engine block；不签署/发药 |
| 请求超出授权 action                         | `AUTHORIZATION_DENIED`，不调用模型或知识检索                      |

不允许用数值 confidence 单独代表临床安全；confidence 不是 authorization，也不是医生批准。任何输出都必须带 limitations、evidence status 和 doctor review requirement。

## 9. ASR/transcription future boundary

ASR/transcription 仅作为未来的输入适配器，不在 WP-03 默认实现。未来若进入独立 work package，应遵守：

1. ASR 原始音频、转录文本和 speaker/time spans 属于受控临时输入，不自动成为正式病历。
2. 音频录制必须有适用的同意、告知、retention、删除、访问和区域/法律治理；未批准时不得录制真实患者。
3. transcript 必须标记不确定词、听不清、speaker attribution 和语言/模型版本；不得把转录当作事实无误。
4. 医生必须审阅并修改 transcript/derived draft；ASR failure 不得阻塞人工输入。
5. raw audio/transcript 不进入普通日志、公共知识库、embedding 或训练语料，除非有单独授权和治理。
6. ASR provider 只能通过 validated adapter 接入，拥有明确 timeout、失败、重试、脱敏和删除策略。

## 10. Security and privacy risks

| 风险                                          | 影响                   | 必须控制                                                                 |
| --------------------------------------------- | ---------------------- | ------------------------------------------------------------------------ |
| Patient data leakage to provider/logs         | 隐私、合规和信任损害   | 最小临时上下文、adapter redaction、无 raw sensitive logs、受控 retention |
| Cross-patient/encounter context mix           | 错误临床建议和隐私泄露 | exact scope、context hash、patient/encounter binding、server-side checks |
| Prompt injection from clinical text/knowledge | 绕过安全规则或数据外泄 | treat content as untrusted data、分离 policy、输出 schema/safety gate    |
| Knowledge poisoning/licensing                 | 错误或违法证据         | source approval、domain metadata、版权/版本/撤销控制                     |
| Model hallucination                           | 错误诊疗建议           | evidence、uncertainty、abstention、doctor review、formal block           |
| Over-trust in confidence                      | 医生误以为安全通过     | 明确 limitation；confidence 不等于 safety/authorization                  |
| AI output becomes formal fact                 | 未确认内容进入病历     | `DRAFT_ONLY`、server state、无自动 FHIR formal write                     |
| Client/provider claim trust                   | 越权或错误 scope       | `AuthorizationService` final boundary；AI 不授予权限                     |
| Replay/stale artifact                         | 旧建议复活             | artifact expiry、draft version、context hash、revocation/recompute       |
| Provider retention/training                   | 数据二次使用           | 合同/配置/治理确认；默认不允许真实患者生产调用                           |
| Sensitive browser storage                     | 本地泄露               | 不在 browser storage 保存长期患者/AI payload 或 credentials              |
| DoS/cost pressure                             | 临床 workflow 受阻     | quotas、timeouts、circuit/degrade；人工 workflow 可继续                  |
| ASR misattribution                            | 错误归属和诊疗         | speaker/time confidence、doctor review、raw transcript boundary          |

所有来自用户、患者、知识文档、模型或 provider 的文本均为不可信数据，不能改变授权、系统政策、数据 owner 或安全状态。

## 11. Audit requirements

AI audit 必须能重建一次调用为何发生、使用了什么范围和证据、产生了什么草稿、医生如何处理，以及是否发生了 abstain/block/failure。至少覆盖：AI request、context assembly、knowledge retrieval、provider invocation、output validation、draft creation/update、evidence view、doctor review action、rejection/ignore、abstention、provider failure、policy block、敏感读取、导出和 audit access。[4]

事件至少包含 actor、tenant/clinic、patient/encounter/draft/artifact reference、action、result、reason、UTC timestamp、correlation ID、context/input/output hash、model/provider/prompt/policy/knowledge/rule versions（适用时）、artifact/draft version 和 retention class。不得记录 raw token、cookie、authorization header、完整患者对象、原始音频、完整敏感 prompt 或未经脱敏的模型响应。

审计事件必须 append-only；更正追加关联事件，不改写历史。高风险 formal action 的必需审计写入失败必须 fail closed；AI provider 失败本身不能阻塞允许的人工草稿保存，但必须形成安全、脱敏、可关联的 degraded evidence。

## 12. Testing strategy

WP-03 后续实现必须以 synthetic-only vertical slice 验证：

| 测试层              | 覆盖重点                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Domain lifecycle    | artifact state、draft-only、expiry、version、doctor action、abstention                                                   |
| Adapter contract    | schema validation、timeout、retry、provider error mapping、no provider-specific leakage                                  |
| Input minimization  | only approved patient/encounter fields、redaction、context hash、no public patient embeddings                            |
| Knowledge retrieval | metadata/domain/published filter、Evidence Pack、source conflict/freshness/licensing block                               |
| Output safety       | invalid schema、unsupported claim、uncertainty、abstain、safety block、no formal write                                   |
| Authorization       | `AuthorizationService` before AI/provider/knowledge calls；denied request makes no external call                         |
| Isolation           | cross-tenant/clinic/patient/encounter negative cases、context mix prevention                                             |
| Doctor review       | accepted/modified/rejected/ignored、version invalidation、evidence visibility、draft remains draft                       |
| Audit               | completeness、append-only、UTC、hash/reference、audit failure semantics、sensitive redaction                             |
| Resilience          | provider outage、knowledge outage、timeout-after-success、duplicate request、manual fallback                             |
| ASR future contract | only interface/negative tests；no real audio or production transcription                                                 |
| E2E synthetic       | confirmed patient → scoped encounter → AI request → evidence/output → doctor review → draft save; formal actions blocked |

测试不得把模型生成的“看起来合理”当作临床正确性证明。高风险临床安全需确定性规则、临床专家评估和独立批准；本计划不替代专业医疗、隐私、网络安全、法律或医疗器械软件评估。[2]

## 13. Rollback strategy

AI Working Layer 必须可独立禁用而不破坏人工临床工作流：

1. AI adapter、knowledge retrieval 或 ASR 发生故障时，进入 `AI_DEGRADED`/disabled，保留人工 Note Draft save/restore。
2. 禁用 AI 不删除已保存的 draft、evidence reference 或 audit；如数据治理要求撤销，采用 append-only revocation/retention 处理。
3. 输出 schema、prompt、policy、model、knowledge snapshot 变更必须版本化；回滚到上一批准版本时，旧 artifact 仍保持原 provenance，不伪装成新结论。
4. 发现跨患者、提示注入、敏感泄露或错误安全结论时，立即阻断 AI generation/review acceptance，转人工流程并保留事件证据。
5. 任何 rollback 都不得恢复自动诊断、自动处方、正式签署、发药或生产 provider fallback。
6. 如果没有安全的上一版本，回退到 AI disabled/abstain，而不是回退到未经验证的模型或 provider。

本阶段不执行生产 rollback、真实数据恢复、provider cutover、模型切换或知识库迁移；这些必须独立批准。

## 14. Non-goals

本 WP-03 计划明确不包含：

| 非目标                              | 处理原则                                                             |
| ----------------------------------- | -------------------------------------------------------------------- |
| Automatic diagnosis/prescription    | 只提供 decision support，不能替代医生判断                            |
| Formal clinical signing/publication | 继续 blocked；不创建 confirmed clinical facts                        |
| Real patient data                   | 不读取、不导入、不用于训练、embedding 或公共 RAG                     |
| Production AI deployment            | 不接入生产 provider、生产 secret、生产流量或 go-live                 |
| External production LLM integration | 只定义 validated adapter boundary，不调用真实生产 provider           |
| OIDC/JWT/IAM changes                | 完全不改变 WP-01 IAM foundation                                      |
| Medication safety engine            | 不实现；处方安全保持 `NOT_AVAILABLE`                                 |
| Dispensing/inventory/billing        | 不写 ERPNext/Marley，不扣库存、不收费                                |
| Patient matching/merge              | 不自动确认、不自动合并、不修改 identity ownership                    |
| ASR implementation                  | 只保留 future boundary，不录音、不转录真实患者                       |
| Knowledge ingestion/migration       | 不执行生产摄取、chunk、embedding、RAG migration 或版权审批替代       |
| Model training/fine-tuning          | 不使用患者数据训练，不建立 case memory                               |
| Clinical correctness certification  | 不以单元测试或模型 confidence 替代临床专家/合规评估                  |
| Large refactor/new microservice     | 优先复用 Integration、working-layer boundary 和现有 design tokens/UI |

## Approval gates before implementation

进入 WP-03 任何代码或数据变更前，架构负责人必须书面批准：

| Gate                 | 必须确认                                                                               |
| -------------------- | -------------------------------------------------------------------------------------- |
| Clinical scope       | 具体只做何种 AI assistance（摘要、结构化草稿、候选提示或其他）及风险级别               |
| Data owner           | input/output、AI artifact、evidence、audit、provider retention 和删除 owner            |
| Context minimization | 允许的字段、用途、context hash、保留时间和脱敏规则                                     |
| Provider boundary    | adapter contract、schema、timeout、error/degrade、provider training/retention policy   |
| Knowledge            | 允许知识域、published filter、licensing、Evidence Pack、患者隔离和检索 owner           |
| Review               | 医生可见 evidence/uncertainty、action vocabulary、version invalidation 和 formal block |
| Audit                | 事件目录、字段、append-only、访问/导出、故障 fail-closed 规则                          |
| Security             | prompt injection、cross-scope、leakage、replay、stale artifact、DoS/cost threat tests  |
| Synthetic validation | 仅 synthetic identities/patients/scopes/clinical states 和 controlled failures         |
| Rollback             | AI disabled/abstain、manual continuity、artifact revocation 和版本回滚方案             |
| Production gate      | 明确 production deployment、真实数据和外部 provider 仍未获批准                         |

在所有 gates 获得批准前，本阶段只提交架构计划，不实现 AI adapter、provider、RAG、ASR 或任何生产 AI 能力。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP02_EXECUTION_REPORT.md "WP-02 Clinical Note Draft Workflow Execution Report"
[2]: ./docs/07-AI-CLINICAL-SAFETY.md "AI Clinical Safety Policy"
[3]: ./docs/06-KNOWLEDGE-ARCHITECTURE.md "Knowledge Architecture Baseline"
[4]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[5]: ./AGENTS.md "AI Clinic OS Repository Constitution"
