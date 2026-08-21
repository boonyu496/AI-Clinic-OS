# AI Clinic OS — Stage 02 WP-02

# Clinical Draft Workflow Completion Execution Plan

- **Status:** `DRAFT_FOR_ARCHITECTURE_REVIEW`
- **Architecture basis:** `AI_CLINIC_OS_STAGE02_WP02_IMPLEMENTATION_PLAN.md`（已批准）
- **Execution scope:** 最小安全 Clinical Draft Workflow Completion vertical slice
- **Current phase:** Implementation Planning only
- **Code changes:** 本阶段禁止
- **Production deployment:** 禁止

> 本文档只定义后续实现的最小文件范围、接口、状态机、版本冲突、审计/provenance、测试、回滚和提交策略。获得下一次架构批准前，不修改代码、schema、migration、doctor-web、生产配置或真实患者数据。

## Execution guardrails

后续实现必须以 WP-01-G 的 runtime 与授权边界为前提：`AuthorizationService` 仍是最终 `ALLOW`/`DENY` 决策边界；患者必须经过人工确认；tenant、clinic、patient、encounter isolation 不得改变。AI 仍然只是 decision support，AI 生成内容必须保持工作层草稿状态，不能自动完成正式诊断、病历签署、处方、发药或其他医疗行为。

本切片建议只完成**临床笔记草稿的可靠保存、恢复、版本冲突和 review boundary**，并让 Diagnosis Draft、Prescription Draft 复用相同的状态/版本/审计原则但不扩大为正式临床行为。处方安全检查尚未实现的能力继续为 `NOT_AVAILABLE`；不允许以结构校验、LLM 输出或 UI 状态伪造安全通过。

## 1. Current code locations involved

| 位置                                                                      | 当前职责                                                                        | 计划用途                                                                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `services/integration/src/domain/clinical-note.ts`                        | `noteDraftInputSchema` 与 `EncounterNoteDraft`                                  | 扩展为明确的 draft status/version/provenance contract；保持输入校验和 draft-only 语义                                                |
| `services/integration/src/ports/encounter-note-repository.ts`             | Note draft repository port                                                      | 增加或确认 save/find 输入中的 expected version、correlation、actor、scope 和冲突错误 contract                                        |
| `services/integration/src/database/encounter-note-repository.ts`          | PostgreSQL note draft 查询、幂等保存、内容 hash、审计写入                       | 实现版本一致性、恢复读取、immutable/version evidence 和 audit boundary；不得直接发布正式 FHIR record                                 |
| `services/integration/src/routes/clinical-notes.ts`                       | GET/PUT encounter note draft 路由                                               | 保持先 resolver、再 `AuthorizationService`、再 encounter/resource 读取和 repository work 的顺序；返回稳定 conflict/degraded envelope |
| `services/integration/src/domain/doctor-workspace.ts`                     | Doctor Workspace 聚合/草稿摘要                                                  | 只读取 scope 内 draft summary；不得把 draft 状态转换为 final                                                                         |
| `services/integration/src/routes/doctor-workspace.ts`                     | 工作台 API                                                                      | 若需要，只增加 draft version/status/provenance summary；不新增授权规则                                                               |
| `services/integration/src/database/workspace-access-audit-repository.ts`  | 工作台访问审计                                                                  | 复用既有审计边界；不得把普通日志作为临床审计替代                                                                                     |
| `services/integration/src/app.ts`                                         | 应用组合、错误映射、readiness                                                   | 仅在需要时接入稳定错误/状态，不改变 WP-01-G runtime selection                                                                        |
| `services/integration/src/routes/clinical-notes.test.ts`                  | Note Draft API 测试                                                             | 添加 save/restore/version conflict/review-boundary/authorization negative tests                                                      |
| `services/integration/src/database/encounter-note-repository.test.ts`     | 仓储幂等、版本和 SQL 边界测试                                                   | 添加 version conflict、repeat save、audit/provenance field tests                                                                     |
| `services/integration/src/app.test.ts`                                    | 应用级 scope、授权、health/readiness 回归                                       | 保持授权前置、客户端 scope spoofing 和 fail-closed 回归                                                                              |
| `services/integration/src/domain/clinical-note.test.ts`（如不存在则新增） | 草稿 schema/state unit tests                                                    | 仅在批准后增加纯领域测试；不引入新服务                                                                                               |
| `services/doctor-web`                                                     | 现有 Demo 工作台和草稿展示（当前未定位到独立 note/diagnosis/prescription 文件） | 默认不修改；仅当现有 API 消费需要适配新字段时，提出最小 UI 变更并单独记录                                                            |

实现前必须再次读取目标模块 README、现有测试、适用 schema/migration 和 API contract。若发现必须修改 doctor-web、数据库 schema、FHIR contract 或新增服务才能满足目标，应先暂停并请求架构复审，而不是扩大范围。

## 2. Existing capability to implementation mapping

| 能力                        | 当前实现/证据                                                                                           | 本 execution slice 的处理                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Patient search/confirmation | Patient routes/gateway 提供候选和人工确认边界                                                           | 不修改匹配策略；不自动选择或合并；仅作为 draft workflow 前置条件                                      |
| Encounter creation          | Patient/encounter routes 支持 Direct Visit，受 scope/AuthZ 保护                                         | 不改创建语义；草稿必须绑定已确认的 encounter 和 patient                                               |
| Note Draft                  | `clinical-note.ts` 定义段落和 `status: "draft"`；repository 已有 save/find、幂等、content hash、version | 作为本切片主实现：保存、恢复、版本冲突、draft/review boundary 和 provenance/audit contract            |
| Diagnosis Draft             | Demo 已有合成 diagnosis draft/version；正式诊断确认 blocked                                             | 不实现自动 diagnosis 或正式 `Condition`；仅定义与 note 相同的 draft/review boundary（如需代码须另批） |
| Prescription Draft          | 结构 validation 可拒绝错误输入；成功路径证据未闭环；安全能力未实现                                      | 不实现安全 engine、签署、下单、发药、库存或财务动作；安全状态保持 `NOT_AVAILABLE`                     |
| Doctor Workspace            | 聚合患者、当前 encounter、历史和 draft summary                                                          | 只显示 draft status/version/updated state；不显示为 confirmed/final                                   |
| FHIR mapping                | Clinical gateway 是受控平台边界；正式事实由 Medplum/FHIR 所有                                           | 本切片不发布正式 FHIR clinical record；只保留未来 mapping contract/reference                          |
| IAM                         | WP-01-G selector、principal、AuthZ、scope 已存在                                                        | 只消费 trusted principal；不改 OIDC/JWT/login/IAM，不接受 client scope/role/qualification             |

## 3. Minimal files expected to change

### Required implementation files

| 文件                                                                  | 预期变更                                                                         | 必须保持                                                                    |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `services/integration/src/domain/clinical-note.ts`                    | 增加服务端 draft lifecycle/provenance/version contract，或将已有 contract 规范化 | 不引入 React、数据库驱动、FHIR SDK 或 LLM SDK；draft != final               |
| `services/integration/src/ports/encounter-note-repository.ts`         | 明确 version conflict、restore、actor/scope/correlation 输入/错误                | port 不授予权限；scope 由 trusted request context + principal 校验          |
| `services/integration/src/database/encounter-note-repository.ts`      | 实现 optimistic concurrency、版本/快照证据、幂等重试和审计引用                   | tenant/clinic/encounter/patient 查询必须全部带 scope；不改正式 FHIR 事实    |
| `services/integration/src/routes/clinical-notes.ts`                   | 保持授权顺序，补充稳定状态/冲突响应                                              | 不从 body 读取 role/scope/confirmation trust；拒绝未确认患者/越权 encounter |
| `services/integration/src/routes/clinical-notes.test.ts`              | 覆盖 API 正向和负向行为                                                          | 测试只使用 synthetic identity/patient/encounter/draft                       |
| `services/integration/src/database/encounter-note-repository.test.ts` | 覆盖 repository save/restore/conflict/audit                                      | 不依赖真实数据库或真实患者；可使用 transaction fake                         |
| `services/integration/src/domain/clinical-note.test.ts`（若需）       | 覆盖状态机和输入 contract                                                        | 纯领域测试，不扩大功能                                                      |

### Conditional files

| 文件/区域                                             | 只有在以下条件满足时才允许变更                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `services/integration/src/domain/doctor-workspace.ts` | 当前 workspace summary 无法展示 draft version/status，且变更只增加非权威显示字段                  |
| `services/integration/src/routes/doctor-workspace.ts` | API contract 需要返回 draft metadata，且不改变授权和资源 scope                                    |
| `services/doctor-web/**`                              | 现有前端无法消费向后兼容的字段；必须是最小展示/restore 适配，不能加入临床规则或确认权威           |
| migration/schema files                                | 本阶段默认禁止；如实现确实需要持久化 schema 变化，必须转为单独 migration approval，不在本切片执行 |

不得修改 IAM、OIDC/JWT、production config、ERPNext/Marley integration、FHIR ownership、库存/收费/支付或大型公共基础设施。

## 4. Data model impact

### 4.1 Preferred no-new-schema path

优先复用现有 note draft persistence 的 `status`、`version`、`content_hash`、`created_at`、`updated_at`、`last_correlation_id` 和 scope columns，以最小代码变化完成保存、恢复和 optimistic concurrency。工作层 provenance 可先通过已有受保护 hash/reference 和 audit event 表达，不在本切片创建新的临床主档或第二套 Patient record。

### 4.2 Required logical fields

如果现有字段不足，先提交独立 schema/migration 设计，不在本次执行中偷偷创建字段。目标逻辑 contract 应至少能表达：

| 字段类别       | 最小内容                                                                                        | 安全目的                                 |
| -------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Identity/scope | draft ID、tenant、clinic、patient、encounter、actor                                             | 防止跨范围读取/写入和错误归属            |
| Lifecycle      | `DRAFT`、`IN_REVIEW`、`RETURNED_FOR_EDIT`、`ABANDONED` 等                                       | 防止普通保存升级为正式记录               |
| Version        | monotonic version、expectedVersion、content hash、previous hash/reference                       | optimistic concurrency、可重放和历史追踪 |
| Provenance     | source type、source reference/span（适用时）、AI model/prompt/knowledge/rule versions（适用时） | 复现 AI/人工内容来源与不确定性           |
| Review         | reviewer reference、review state、reason、reviewedVersion                                       | 防止旧版本 review 被误用                 |
| Audit          | action、result、reason、correlation ID、before/after hash/reference                             | 追责和不可变证据                         |

不保存 raw token、secret、完整患者对象、无限期原始音频或未经批准的原始资格材料。任何 migration 必须有编号、数据影响、历史行处理、tenant scope、回滚方案和独立批准。

## 5. API contract impact

本切片优先保持现有 endpoint 兼容，只增加明确的 draft metadata 和稳定错误 envelope：

| Endpoint                                     | 预期行为                                                                                                    | 禁止行为                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `GET /v1/encounters/:encounterId/note-draft` | 返回 scope 内 note draft、status、version、updatedAt、provenance summary（必要时）                          | 不返回未授权 encounter；不把 draft 当 formal record                   |
| `PUT /v1/encounters/:encounterId/note-draft` | 首次保存不带 expectedVersion；更新必须带 expectedVersion；成功返回新 version                                | 不允许 body role/scope/actor 创建 trust；不允许普通 save confirmation |
| Review endpoint（如确有需要）                | 只提交 `DRAFT -> IN_REVIEW`，绑定当前 version                                                               | 不实现 `CLINICIAN_CONFIRMED` 或 formal publication                    |
| Restore behavior                             | GET 读取服务器最近有效 draft；明确版本和冲突状态                                                            | 不以客户端 local storage 覆盖服务器新版本；不升级状态                 |
| Error envelope                               | `NOTE_VERSION_CONFLICT`、`IDEMPOTENCY_KEY_REUSED`、`CLINICAL_ACCESS_FORBIDDEN` 等稳定 code + correlation ID | 不泄露 SQL、stack、患者对象或 secret                                  |

每个请求都必须先解析可信 principal，再调用 `AuthorizationService`，再读取 encounter/patient 和 draft；失败时不得执行后续 protected work。所有跨系统或异步操作若未来新增，必须定义 operation ID、idempotency key、重试和人工 reconciliation。

## 6. Frontend impact (if any)

默认 frontend impact 为**无代码修改**。若后端返回字段保持向后兼容，当前工作台可以继续展示草稿。只有在浏览器 restore 或状态边界无法被现有界面表达时，才允许对 doctor-web 做最小适配，且必须遵守：

| UI 需要表达         | 允许方式                                     | 禁止方式                               |
| ------------------- | -------------------------------------------- | -------------------------------------- |
| Draft vs final      | 明确文字、状态图标和 disabled action         | 只用颜色；把 draft 标签省略            |
| AI vs manual        | `DRAFT_AI_GENERATED` 与人工 draft 语义区分   | 把 AI 文本显示为医生已确认             |
| Version conflict    | 提示服务器版本、用户版本和人工选择入口       | 静默覆盖或自动合并临床内容             |
| Restore             | 读取服务器 draft 并显示更新时间/version      | 以 browser state 重新建立信任或授权    |
| Review boundary     | 仅允许进入 review；显示未确认                | 普通 save 按钮直接变成 confirmed/final |
| Prescription safety | `NOT_AVAILABLE`、blocked、原因和人工替代路径 | 虚构 safety pass、签署、发药或扣库存   |

前端不能编码 authoritative patient matching、scope、permission、clinical state transition 或 safety rule；这些属于服务端 domain/application 层。

## 7. State machine implementation approach

### 7.1 Server-side states

首个实现切片只允许工作层状态：

```text
DRAFT_MANUAL / DRAFT_AI_GENERATED
  -> IN_REVIEW
      -> RETURNED_FOR_EDIT
  -> ABANDONED / EXPIRED

CLINICIAN_CONFIRMED -> BLOCKED_IN_WP02
PUBLISHED_FORMAL_RECORD -> BLOCKED_IN_WP02
```

`CLINICIAN_CONFIRMED`、`PUBLISHED_FORMAL_RECORD`、正式 diagnosis、正式 prescription、dispense 和 billing 不是本切片的可达状态。服务端必须拒绝任何客户端直接提交这些状态。

### 7.2 Transition rules

| 当前状态           | 允许动作                  | 新状态                       | 授权/审计要求                                            |
| ------------------ | ------------------------- | ---------------------------- | -------------------------------------------------------- |
| DRAFT_*            | save with correct version | same draft state + version+1 | draft write action、actor、hash、correlation             |
| DRAFT_*            | submit review             | `IN_REVIEW`                  | 明确 action、当前 version、审计                          |
| IN_REVIEW          | return with reason        | `RETURNED_FOR_EDIT`          | reviewer、reason、version、审计                          |
| RETURNED_FOR_EDIT  | edit/save                 | `DRAFT_*` + version+1        | 原 review invalidated、审计                              |
| any working state  | abandon/expire            | `ABANDONED`/`EXPIRED`        | reason、actor、retention policy                          |
| any draft          | confirm/sign/publish      | reject                       | `FORMAL_SIGNING_BLOCKED`，不产生 formal write            |
| prescription draft | execute/dispense          | reject                       | `PRESCRIPTION_SAFETY_NOT_AVAILABLE`，不写 ERPNext/Marley |

状态变更必须由服务端 domain transition 函数执行；不能仅由 request body 的 `status` 字段或 UI route 决定。review/confirmation 必须绑定 immutable version；版本变化会使之前的 review 失效。

## 8. Version conflict handling

采用 optimistic concurrency + idempotency：

1. 首次保存不携带 `expectedVersion`，服务端创建 version 1。
2. 后续保存必须携带客户端看到的 `expectedVersion`；服务端在 tenant/clinic/encounter/patient scope 内锁定或原子比较当前版本。
3. 版本一致时写入新版本、更新 content hash 和 correlation reference，并记录 draft saved audit event。
4. 版本不一致时返回 409 `NOTE_VERSION_CONFLICT`，不覆盖服务器版本，不触发 review/confirmation，不调用 formal FHIR write。
5. 同一 idempotency key 重放且内容 hash 相同则返回原结果；内容不同则返回 409 `IDEMPOTENCY_KEY_REUSED`。
6. timeout-after-success、重复请求、out-of-order 和 retry 必须可重放且不重复产生临床事实；无法自动合并时转人工选择。
7. restore 总是读取服务器当前有效版本，显示 version/updatedAt；不得使用 browser storage 作为权威数据。

冲突错误应包含稳定 code、correlation ID、当前服务器 version（如安全允许）和人工处理提示，不包含 SQL、stack、患者全文或敏感身份材料。

## 9. Audit/provenance implementation boundary

### Audit boundary

每次 draft read、create、update、restore、submit review、return、abandon/expire、冲突、blocked confirmation、blocked prescription safety action 都应产生适用的审计证据。审计字段至少包括 actor、tenant/clinic、patient/encounter/draft reference、action、result、reason、UTC timestamp、correlation ID、source/device metadata、before/after hash 或 snapshot reference。审计访问和导出本身也应被审计。

WP-02 实现不得创建“普通日志即审计”的替代路径。高风险正式动作当前被 blocked；未来若进入正式确认，必需 audit write 失败必须 fail closed。AI/ASR/knowledge provider 失败不得阻塞人工 draft save，但必须保留 degraded/error 状态和 safe diagnostic code。

### Provenance boundary

手工草稿至少保存 author/editor、source type、时间、version/hash 和 encounter context。AI 草稿还必须保存 source transcript/evidence span（适用时）、model/provider/version、prompt version、knowledge snapshot/version、rule-engine version、输入/输出 hash、不确定性和最终 clinician action；当前本切片不执行 formal clinician confirmation。不得把 raw transcript、raw audio、完整处方或患者对象写入普通日志。

Provenance 只说明内容来源与演进，不授予权限。权限始终由 trusted principal、资源 scope 和 `AuthorizationService` 决定。

## 10. Test implementation plan

| 测试层            | 必须新增/保持的覆盖                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Domain            | 合法/非法状态转换、draft != final、review version binding、abandon/expiry、prescription `NOT_AVAILABLE`                       |
| Repository        | 初次保存 version 1、正确 expectedVersion 更新、错误 version 409、同 key replay、内容冲突、scope filter、audit event           |
| API integration   | GET restore、PUT save、review boundary、stable errors、correlation ID、授权先于 gateway/repository                            |
| Authorization     | 缺 principal、缺 membership、scope mismatch、patient/encounter mismatch、无资格/错误 role 全部 deny；deny 后无 protected work |
| Security negative | header/body/URL/frontend flag/role claim 不能创建 scope、actor、review 或 final trust                                         |
| Recovery          | refresh restore、重复保存、timeout-after-success、out-of-order、服务器版本优先、degraded provider                             |
| Provenance/audit  | manual/AI metadata、hash/reference、actor/time/version、append-only contract、敏感字段不进入日志                              |
| FHIR contract     | draft 不映射为 confirmed `Condition`/`DocumentReference`/`MedicationRequest`；无 formal write                                 |
| E2E synthetic     | patient search → human confirm → encounter → note draft save → restore → conflict → review boundary → blocked formal action   |
| Regression        | WP-01-G resolver selection/readiness、`AuthorizationService`、tenant/clinic isolation 全部保持通过                            |

所有测试仅使用 synthetic patient、encounter、principal、draft、scope 和 controlled failure injection。测试必须记录预期、实际、错误 code、correlation ID（适用时）和是否触发了 protected work。

## 11. Rollback plan

实现应拆成小型、可反向应用的提交：domain contract → repository behavior → API/error contract → tests → optional UI adaptation。任何一层出现临床安全或隔离回归时，优先关闭新 draft/review 入口，回到已批准的 draft-only 路径或安全不可用状态。

回滚必须满足：

| 场景                          | 回滚动作                                          | 安全结果                               |
| ----------------------------- | ------------------------------------------------- | -------------------------------------- |
| 新状态机不安全                | 禁用 review/新 draft path                         | 既有 draft 保持 draft，不升级为 final  |
| version conflict 缺陷         | 停止写入或回到只读 restore                        | 不覆盖服务器版本、不丢历史             |
| audit/provenance 失败         | 对高风险动作 fail closed；人工 draft 可按批准降级 | 不伪造审计或确认                       |
| 外部 gateway/provider 故障    | 显示 degraded，保留人工允许的本地工作流           | 不伪造 FHIR/安全成功                   |
| migration/schema 需要但未批准 | 停止实施并请求独立 migration gate                 | 不创建 schema，不写真实数据            |
| 版本回退                      | Surgical revert 本切片提交                        | 不删除正式事实、不恢复被阻断的正式动作 |

回滚不得恢复自动诊断、自动处方、处方签署、发药、库存、收费或绕过患者确认/`AuthorizationService` 的路径。不得修改 IAM、OIDC/JWT、生产配置或生产部署作为回滚手段。

## 12. Commit strategy

提交策略必须保证审查者可以独立验证每个安全边界：

| 顺序 | Commit 内容                                     | 约束                                                                      |
| ---- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| C0   | 记录 baseline HEAD、工作树状态、受影响文件清单  | 不 reset/clean；无关变更不暂存                                            |
| C1   | Draft domain/state/version contract             | 纯领域变更；不含 UI、FHIR write 或 migration                              |
| C2   | Repository save/restore/conflict/audit behavior | 只改 scope 内 draft；保留 idempotency 和 fail closed                      |
| C3   | API route/error contract                        | 保持 resolver → AuthZ → resource → repository 顺序                        |
| C4   | Focused tests and regressions                   | synthetic-only；包含负向安全和 blocked formal action                      |
| C5   | Optional doctor-web adapter                     | 仅在 API 向后兼容不足时，单独提交最小展示/restore 变化                    |
| C6   | Evidence/report                                 | 记录 changed files、tests、security checks、rollback 和 known limitations |

每个 commit 应保持可构建、可测试和可回滚；不混入 IAM、OIDC/JWT、外部平台、schema、migration、生产部署或大型重构。开始编码前，必须获得本 execution plan 的下一次架构批准。

## Explicit non-goals

本执行计划不包含 OIDC、JWT、Login、Password、Session、Refresh Token、IAM changes、production identity、真实患者数据、production deployment、formal clinical signing、automatic diagnosis、automatic prescription、medication dispensing、inventory/billing integration、ERPNext/Marley changes、FHIR formal publication、Safety Engine implementation、patient auto-merge、large refactor、new microservice、new top-level database 或未经批准的 migration。

Prescription safety remain `NOT_AVAILABLE`；formal signing remains blocked；AI remains decision support only；patient confirmation remains human controlled；tenant/clinic/patient/encounter isolation and `AuthorizationService` final boundary remain unchanged。

## Approval requested before coding

请在代码修改前批准：

1. 以 Note Draft 的 save/restore/version conflict/review boundary 作为唯一主纵向切片。
2. 优先复用现有 schema；任何 schema/migration 需要单独批准，不在本切片执行。
3. 默认不修改 doctor-web；若确需 UI 适配，作为独立 optional commit 审查。
4. 允许新增/扩展 synthetic-only domain、repository、API 和 regression tests。
5. 接受所有正式临床行为、处方安全和生产 FHIR publication 在本切片保持 blocked/`NOT_AVAILABLE`。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP02_IMPLEMENTATION_PLAN.md "WP-02 Clinical Workflow Completion Architecture Plan"
[2]: ./AI_CLINIC_OS_STAGE01C_DEMO_FREEZE_FINAL_ASSESSMENT.md "Stage 01C Demo Freeze Final Assessment"
[3]: ./docs/07-AI-CLINICAL-SAFETY.md "AI Clinical Safety Policy"
[4]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[5]: ./docs/16-TEST-STRATEGY.md "Testing Strategy Baseline"
[6]: ./AGENTS.md "AI Clinic OS Repository Constitution"
