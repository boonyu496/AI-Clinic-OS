# WP-MVP-04A Atomicity Fix Report

| 项目       | 内容                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| 工作包     | WP-MVP-04A Atomicity Closure                                                                           |
| 日期       | 2026-08-21（GMT+8）                                                                                    |
| 修复状态   | **IMPLEMENTED + TESTED；等待架构审查**                                                                 |
| 数据范围   | 仅 AI 工作层与既有未签署 Note Draft；不改变 FHIR/ERP/正式病历所有权。                                  |
| API 兼容性 | `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/apply-to-note-draft` 的请求和成功响应结构不变。 |

## 问题与最小修复

原实现由路由顺序调用 `EncounterNoteRepository.saveDraft()` 和 `AiDraftRepository.recordApplication()`。两者各自开启事务，导致成功的 Note Draft 与 AI application review/audit 可能分离提交。修复将该编排移出路由，增加一个窄的 `AtomicApplyReviewedAiDraftPort`。生产实现仍使用既有 `PostgresAiDraftRepository`、`PostgresEncounterNoteRepository` 和 `PostgresSqlDatabase`，不新增框架、表、迁移、消息队列、分布式事务或临床能力。

在单一 `PostgresSqlDatabase.transaction(...)` 中，系统依次锁定并校验已审核 Draft、拒绝已有 Application Event、保存医生明确提交的 Note Draft、写入 `APPLIED_TO_NOTE_DRAFT` Review Event，并写入 `AI_DRAFT_APPLIED_TO_NOTE_DRAFT` Audit Event。任一语句失败时，`PostgresSqlDatabase` 执行 rollback；没有独立的第二个提交点。

| 不变量     | 修复后的实现                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| 医生确认   | 浏览器仍提交医生确认的 Note Draft 字段；服务端不从 AI candidate 自动映射。                                    |
| AI 安全    | Draft-only、禁诊断/处方/治疗/剂量、Schema、授权、tenant/clinic/patient/encounter scope 均未变更。             |
| 原子性     | Note Draft、其临床工作层审计、AI Application Event 与 AI Audit 均在一个数据库 transaction 内完成。            |
| 失败语义   | Note 保存或 AI audit/event 任一失败，整个 transaction rollback。                                              |
| 重复 Apply | 已存在 `APPLIED_TO_NOTE_DRAFT` 事件时，在任何 Note Draft 或 Audit 写入前返回 `409 AI_DRAFT_ALREADY_APPLIED`。 |

## 验证证据

| 场景                | 验证方法                                                                                                                                              | 结果                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 成功路径            | 新增 `ai-draft-repository.atomic-apply.test.ts`，断言同一 transaction 的调用轨迹依次为 Draft lock、重复检查、Note save、Application Event、AI Audit。 | **通过**；单次 commit。                                                             |
| Note Draft 保存失败 | 在共享 transaction 内模拟 Note Draft persistence 错误。                                                                                               | **通过**；无 Application Event/AI Audit 写入，单次 rollback。                       |
| AI Audit/Event 失败 | 在 Application Event 后模拟 AI audit 写入错误。                                                                                                       | **通过**；Note Draft 与 Event 不提交，单次 rollback。                               |
| 重复 Apply          | 模拟已有 `APPLIED_TO_NOTE_DRAFT` Event。                                                                                                              | **通过**；`409 AI_DRAFT_ALREADY_APPLIED`，在 Note/Audit 写入前拒绝，单次 rollback。 |
| 路由边界            | AI 路由测试断言 Apply 仅调用 atomic application service，不再直接调用两个独立仓储。                                                                   | **通过**。                                                                          |
| 服务回归            | 完整 Integration Vitest。                                                                                                                             | **通过：28 个文件 / 142 项测试。**                                                  |
| 类型检查            | Integration TypeScript `--noEmit`。                                                                                                                   | **通过**。                                                                          |

## 变更文件

| 文件                                                                         | 变更目的                                                                          |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `services/integration/src/ports/ai-draft-repository.ts`                      | 定义最小原子 Apply Port 与命令/结果契约。                                         |
| `services/integration/src/database/encounter-note-repository.ts`             | 提取 `saveDraftInTransaction`，复用既有 scope、幂等、并发和临床审计逻辑。         |
| `services/integration/src/database/ai-draft-repository.ts`                   | 在同一 transaction 内执行 Draft 校验、Note Draft、Application Event 与 AI Audit。 |
| `services/integration/src/application/ai-draft-application-service.ts`       | 提供唯一的原子 Apply 应用用例。                                                   |
| `services/integration/src/routes/ai-drafts.ts`                               | 将原双仓储串联替换为单一应用服务命令。                                            |
| `services/integration/src/server.ts`                                         | 将同一 Note Draft 仓储注入原子 Apply Port。                                       |
| `services/integration/src/database/ai-draft-repository.atomic-apply.test.ts` | 新增成功、两种回滚和重复应用测试。                                                |

## 审查结论

本修复关闭了此前确认的**应用事务设计缺口**，且没有改变 AI 输出、临床确认、数据外发、模型调用、数据库 schema、权限或正式病历边界。它可标记为 `IMPLEMENTED + TESTED`。由于本次原子性场景使用受控 transactional executor 的恢复测试，而非新增独立 PostgreSQL E2E 运行，应在后续可用的受控数据库 CI 环境补一条真实 PostgreSQL failure-injection test 后再考虑提升为 `E2E-VERIFIED`。该剩余验证不影响本次“系统代码只有一个提交事务边界”的结构性结论。
