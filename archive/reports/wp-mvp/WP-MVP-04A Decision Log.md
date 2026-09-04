# WP-MVP-04A Decision Log

| 项目     | 决策                                |
| -------- | ----------------------------------- |
| 工作包   | WP-MVP-04A AI 病历整理助手 Core MVP |
| 日期     | 2026-08-21                          |
| 决策状态 | **已实施，待架构审查**              |

## 决策

采用 **`AIProvider` Port + `DeepSeekProviderAdapter` + 独立 AI working layer + 医生显式应用** 的最小垂直切片。DeepSeek 只可在服务端、development/test 和合成测试数据条件下调用；Provider 输出是一份严格 Schema 的 `AI_Draft`，不能直接或间接写入 Note Draft、FHIR、ERP、处方、库存、收费或正式病历。

浏览器只与 Integration API 通信，不包含任何 DeepSeek endpoint、模型名、Key 或 Provider SDK。工作层以 `AI_Run`、`AI_Draft`、`AI_Review_Event` 和最小 `AI_Audit_Event` 保留必要的 scope、Provider/model、Prompt 版本、hash、关联 ID、审核和应用证据。实际病历草稿保存仍复用既有 `EncounterNoteRepository`，且只可由已经审核的医生在独立的 apply 命令中以明确提交的 Note Draft 内容触发。

## 原因

本切片需要证明真实外部 Provider 的适配、输入输出校验、失败处理、审计和医生工作流可闭环，同时不能把 AI 变成第二临床事实源或自动化诊疗组件。通过让应用服务完全不依赖 Note Draft/FHIR/ERP 写端口，可以从结构上阻止“生成即写入”的风险；通过让 UI 将候选和手工病历草稿分开显示，可以让医生的审核和应用动作成为可见、可测试、可审计的显式边界。

没有复制或引入完整开源 AI 项目。已核验官方 `openai/openai-node`（Apache-2.0）与通用 Vercel AI SDK；在现有 Node 22、原生 `fetch`、Zod、Fastify 与严禁复制第三方源码的仓库规则下，小型自有 DeepSeek Adapter 更小、可审计性更高，也避免了不必要的框架、供应链和多模型语义。

## 用户可见行为

Doctor Workspace 展示独立的“AI 病历整理候选”区域和明确的“仅候选 · 不会自动写入病历”标签。医生只能以 `Synthetic test only:` 开头的合成文本测试该功能；AI 只返回事实性主诉/现病史、客观检查和限制说明。医生可接受、修改后接受或拒绝，且只有接受后的候选可被显式应用到未签署的手工 Note Draft。诊断、处方、治疗、剂量建议、正式签署和生产诊所启用都没有实现入口。

## 后果

该设计有意限制产品价值：它不是生产临床 AI，也没有患者真实数据、知识检索、多模型、Prompt 管理、完整审批或生产 IAM。其价值在于提供一个可审查的真实 Provider 技术闭环，并将安全边界、失败降级、权限和审计留在首要位置。未来任何扩大数据类别、模型能力、患者外发或正式记录写入的变更都必须通过新的 ADR 和独立批准。

## Runtime Validation Closure Decision（2026-08-21）

在一次真实 DeepSeek 合成调用中，模型返回了嵌套的 `subjective` 对象。现有严格 Schema 正确拒绝了该响应，未创建可用候选或触发任何临床写入。决策是不接受对象/数组兼容映射，也不放宽白名单，而是将服务端提示细化为：`subjective` 与 `objective` 只能为单个平面 JSON string 或 `null`，`limitations` 只能为短字符串数组；同时仅将缺失的允许字段规范化为 `null`。这一决定保持审计可读性、临床候选的最小结构与禁止字段防线，并已经通过真实 Provider 复验和新增回归测试。

事务审查确认，当前显式 Apply 端点不具备跨 Note Draft 和 AI working layer 的全有或全无语义。现有实现保持“医生提交确认字段、AI 不能自动写病历”的临床安全边界，因此本次不借运行验证名义重构路由或仓储。决策是将其作为独立、经批准的最小 follow-up：引入单一共享事务的 Apply Port，并以真实 PostgreSQL 失败恢复测试验证。此前不得把工作包标记为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。

## Atomicity Closure Decision（2026-08-21）

决定采用 **`AtomicApplyReviewedAiDraftPort` + 既有 `PostgresSqlDatabase.transaction`**，而不引入 CQRS、Event Sourcing、Outbox、消息队列或分布式事务。该 Port 只承载一个医生已审核 AI Draft 的显式应用动作：用浏览器提交的医生确认字段保存工作层 Note Draft，再写 `APPLIED_TO_NOTE_DRAFT` Review Event 和 AI Audit；三类写入使用同一 transaction。

此设计的理由是原缺口完全位于单一 PostgreSQL 数据库内，已有事务抽象和两个仓储实现已经具备所需的 tenant/clinic scope、行锁、幂等、并发和审计机制。通过将 `saveDraftInTransaction` 公开给同一基础设施层复用，并让应用服务成为路由唯一编排点，可以消除双提交窗口，而不让 UI、Provider 或 domain 层了解 SQL。

重复 Apply 不再被静默重放：若同一 AI Draft 已有 `APPLIED_TO_NOTE_DRAFT` Event，命令返回 `409 AI_DRAFT_ALREADY_APPLIED`，并在任何 Note Draft 或 Audit 写入前 rollback。这符合本阶段“幂等拒绝”的明确要求；普通 Note Draft 保存原有的 idempotency 行为不变。

当前结论为 `IMPLEMENTED + TESTED`。新增恢复测试证明共享事务的 commit/rollback 编排；真实 PostgreSQL failure-injection E2E 仍列为 TD-04A-10。该未完成验证不允许提升为 `E2E-VERIFIED`，但不会恢复旧的双事务实现。

## Final Closure Enhancement Decision（2026-08-22）

决定采用一个窄的、只读的 **“当前 Encounter 最新 pending AI Draft”** 恢复契约，而不向 Doctor Workspace 主读模型塞入 AI 数据、不把 `aiDraftId` 保存在浏览器、不增加轮询/WebSocket、也不引入恢复后台任务。恢复端点必须先通过既有可信 principal、`AI_DRAFT_READ` 授权和受信 Encounter 解析，随后以 tenant、clinic、patient、encounter 四元 scope 查询；无候选以 `200 { draft: null }` 表示，未授权仍 fail-closed。

数据库只选择没有终态医生审核事件的最新候选，并在成功返回候选时追加 `AI_DRAFT_RECOVERED_FOR_REVIEW` 审计。恢复仅把原候选重新显示为 `PENDING_REVIEW`，不会自动审核、自动应用、修改 Note Draft 或创建正式记录；既有 review 与 Atomic Apply 路径完全保持不变。

前端在 Encounter 变化时清除旧候选与未提交叙述，并在恢复完成前禁用生成以避免异步覆盖。恢复权限错误或 Provider 失败被明确显示为 AI 面板降级状态，手工 Note Draft 的读取和保存仍独立可用。该决策关闭 TD-04A-11 的功能缺口，但不提升 `IMPLEMENTED + TESTED` 的验证等级。
