# WP-MVP-04A Runtime Validation Report

| 项目     | 结果                                                                                    |
| -------- | --------------------------------------------------------------------------------------- |
| 验证日期 | 2026-08-21（GMT+8）                                                                     |
| 验证数据 | **合成、非患者数据**；不含任何真实 Patient、Encounter、临床记录或身份信息。             |
| 总体状态 | **部分关闭：Provider 与迁移已集成验证；应用原子性确认不满足，须在独立修复工作包解决。** |
| 生产资格 | **不具备。** 不允许真实患者数据外发或生产诊所启用。                                     |

## 结论摘要

本次验证确认 `DeepSeekProviderAdapter` 已可使用仅驻留于服务端子进程的临时密钥，对真实 DeepSeek `deepseek-chat` 发起合成数据调用，并使模型返回的候选通过严格服务端 Schema。初次真实响应曾生成嵌套的主诉对象，未满足平面 `subjective` / `objective` 契约；该输出被安全地拒绝。随后将服务端提示强化为“字符串或 null，禁止对象/数组”，并规范化模型省略的空字段为 `null`，复验通过。这是一次**真实 Provider 集成验证**，而不是 Mock 结果。

在隔离沙箱的空 PostgreSQL 16 实例中，0001 至 0006 迁移按顺序成功执行。结构和行为证据保存于 [`WP-MVP-04A Fresh PostgreSQL Migration Evidence.txt`](./WP-MVP-04A%20Fresh%20PostgreSQL%20Migration%20Evidence.txt)。验证包含表、字段、约束、索引、外键，以及 tenant/clinic 非空 scope。AI 相关的 scoped idempotency、外键、tenant 非空和单一终态审核约束均已实际触发并获得预期拒绝。

应用端点的事务审查结论为**否**：当前 `apply-to-note-draft` 先在一个事务中保存 Note Draft，然后在另一事务中写入 `APPLIED_TO_NOTE_DRAFT` 事件和 AI 审计。因此二者不是单一原子提交；若第二步失败，工作层病历草稿可已经持久化而 AI 应用审计缺失。此结论不是理论猜测，而是由路由和两个仓储的独立事务边界直接证明。[1] [2] [3]

## 1. DeepSeek Synthetic Runtime Validation

| 验证项目                       | 结果       | 证据与边界                                                                                                                                                   |
| ------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 服务端密钥使用                 | **通过**   | `DEEPSEEK_API_KEY` 仅注入单次服务端测试子进程；未写入 `.env`、Git、浏览器、数据库业务字段或普通日志。                                                        |
| 真实 Provider 调用             | **通过**   | HTTP 200、`finish_reason=stop`；真实 Adapter 定向验证 1/1 通过。                                                                                             |
| AIProvider → DeepSeek → Schema | **通过**   | `DeepSeekProviderAdapter` 对真实模型结果执行 JSON 解析、禁止字段检查与 `aiDraftCandidateSchema` 验证。                                                       |
| Provider 证据字段              | **通过**   | 验证请求固定为 `provider=deepseek`、`model=deepseek-chat`、`prompt_version=ai-note-structuring-v1`、`correlation_id=runtime-synthetic-validation-20260821`。 |
| AI Draft-only 边界             | **通过**   | Adapter 只返回候选；不存在 Note Draft、FHIR、ERP、处方或正式病历写入依赖。                                                                                   |
| 禁止诊疗字段                   | **通过**   | Schema 只允许 `schemaVersion`、`subjective`、`objective`、`limitations`；诊断、处方、治疗、剂量及计划字段仍被拒绝。                                          |
| 真实患者数据                   | **未使用** | 输入带 `Synthetic test only:` sentinel，仅包含合成咳嗽叙述。                                                                                                 |

> 初次真实模型调用被 Schema 拒绝是一个有效的安全结果：系统没有以宽松映射或自动降级把嵌套对象写入工作层。修复只强化提示并对省略的 null 字段作服务端规范化，未扩大可接受字段集合。

## 2. Fresh PostgreSQL Migration Validation

| 检查项      | 结果     | 已验证内容                                                                                        |
| ----------- | -------- | ------------------------------------------------------------------------------------------------- |
| 空数据库    | **通过** | 使用新建的隔离 PostgreSQL 16 数据库，无既有业务记录。                                             |
| 迁移执行    | **通过** | 0001、0002、0003、0004、0005、0006 依次以 `ON_ERROR_STOP` 执行成功。                              |
| AI 工作层表 | **通过** | `ai_run`、`ai_draft`、`ai_review_event`、`ai_audit_event` 均已创建。                              |
| scope 约束  | **通过** | 所有 AI 表的 `tenant_id` 与 `clinic_id` 均为 `NOT NULL`。                                         |
| 幂等性      | **通过** | `ai_run(tenant_id, clinic_id, idempotency_key_hash)` scoped unique index 实际拒绝重复插入。       |
| 外键        | **通过** | `ai_draft.ai_run_id`、AI audit 与 review 关联外键已创建；缺失 Run 的 Draft 插入实际失败。         |
| 审核终态    | **通过** | 同一 Draft 在已有 `ACCEPTED` 后再写 `MODIFIED` 被唯一约束拒绝。                                   |
| 索引        | **通过** | AI Run scope/status、AI Draft scope/run、Review scope/draft、Audit scope/encounter 索引均已存在。 |

## 3. AI Draft → Review → Apply 运行证据

既有 Integration 自动化测试已经覆盖生成不写 Note Draft、医生拒绝、修改后审核和显式应用等工作流，并在上一提交基线中通过 27 个测试文件 / 137 项测试。此次真实 Provider 调用再次确认了链路的前半段能够得到符合 Schema 的实际候选。为避免误报，本报告将“真实 Provider + 同一进程数据库应用闭环”标记为**尚未取得一条单进程端到端证据**：隔离 PostgreSQL 的迁移/约束已验证，真实 Provider 的 Adapter 已验证，应用/审核/显式应用则有既有自动化回归证据。该缺口不影响本次对事务不原子的结论，但在原子性修复完成后必须补充一条共享事务的真实数据库 E2E 测试。

## 4. 事务边界审查

| 步骤            | 当前实现                                      | 事务归属                       | 结论                                          |
| --------------- | --------------------------------------------- | ------------------------------ | --------------------------------------------- |
| 医生审核        | `reviewDraft` 写 Review Event 与 AI Audit。   | AI repository 自身事务。       | AI 侧原子。                                   |
| 保存 Note Draft | 路由调用 `noteRepository.saveDraft`。         | Note repository 自身事务。     | 与 AI 应用事件不同事务。                      |
| 记录应用        | 路由随后调用 `repository.recordApplication`。 | AI repository 的另一独立事务。 | AI Event + AI Audit 原子，但不含 Note Draft。 |

当前风险窗口位于 Note Draft 已成功提交而 `recordApplication` 未执行或失败时。此时医生确认的工作层草稿存在，但对应的 `APPLIED_TO_NOTE_DRAFT` review event 与 `AI_DRAFT_APPLIED_TO_NOTE_DRAFT` audit event 可能缺失；请求将向调用方返回失败，重试需要依赖幂等性和人工对账，而不是全有或全无语义。

### 最小修复方案（不在本次范围内实现）

应新增一个**窄的 Infrastructure Atomic Apply Port**，而不是让路由串联两个仓储调用。该 Port 以同一个 `TransactionalSqlExecutor` 包装以下操作：锁定并验证已审核 AI Draft；用医生提交的 Note Draft 字段保存或更新 `encounter_note_draft`；写入 `APPLIED_TO_NOTE_DRAFT` Review Event；写入 AI Audit；最后在单一 `COMMIT` 成功。任何一步失败必须 `ROLLBACK`，从而同时撤销 Note Draft 和 AI 应用证据。该修复无需新表或迁移，仍保持浏览器提交医生确认字段、AI 不自动映射字段、全部 scope/版本/幂等检查不变。

建议将修复拆入新的、经批准的 WP-MVP-04A follow-up：新增单一 `applyReviewedAiDraftToNoteDraft` 用例/端口，实现共享事务，并增加以下真实 PostgreSQL 测试：在 AI audit 插入前故意失败时 Note Draft 不存在；在 Note Draft 写入失败时 AI application event 不存在；成功路径同时存在 Note Draft、Review Event 和 Audit Event；同一幂等键重放不会重复创建任一记录。

## 5. 架构审查判定

本次应保持 `IMPLEMENTED + TESTED + PROVIDER_INTEGRATION_VERIFIED + MIGRATION_INTEGRATION_VERIFIED`，而不应标注为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。在原子应用修复、真实 Postgres E2E 失败恢复测试、受控 Secret Manager、数据外发审批和临床安全/隐私审批完成前，系统必须持续保持 synthetic-only、development/test-only 与 Draft-only。

## References

[1] [AI Draft apply route](./services/integration/src/routes/ai-drafts.ts#L179-L223)

[2] [Note Draft repository transaction](./services/integration/src/database/encounter-note-repository.ts#L246-L317)

[3] [AI application event transaction](./services/integration/src/database/ai-draft-repository.ts#L509-L552)
