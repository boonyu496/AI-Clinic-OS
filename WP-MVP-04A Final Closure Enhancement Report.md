# WP-MVP-04A Final Closure Enhancement Report

| 项目     | 内容                                                                                       |
| -------- | ------------------------------------------------------------------------------------------ |
| 工作包   | WP-MVP-04A AI 病历整理助手 MVP Alpha                                                       |
| 闭环项   | TD-04A-11：AI Draft Refresh Recovery                                                       |
| 日期     | 2026-08-22（GMT+8）                                                                        |
| 实施状态 | **IMPLEMENTED + TESTED；等待架构审查**                                                     |
| 验证等级 | 组件、路由、Integration、类型检查与构建已通过；不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。 |

## 1. 目标与结论

本次实现使医生在浏览器刷新、页面重挂载或重新进入同一 Encounter 后，能够恢复**当前 tenant / clinic / patient / encounter 范围内最新的待审核 AI 候选**。恢复结果始终停留在 AI working layer，显示为 `PENDING_REVIEW`、`draftOnly: true` 和 `formalState: blocked`；系统不会自动审核、不会自动应用，也不会将候选写入 Note Draft。

恢复后的候选仍须由授权医生显式接受、修改后接受或拒绝。只有已接受或修改后接受的候选，才能继续沿用既有原子 Apply 流程，由医生确认的 Note Draft 字段在同一事务中保存并写入应用事件与 AI 审计。该变更没有修改 DeepSeek Provider、候选 Schema、审核语义、应用原子性、正式临床记录边界、数据所有权或外部数据外发策略。[1] [2]

## 2. 最小恢复契约

| 层级             | 实现                                                                                                                                                                             | 安全与业务边界                                                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 仓储端口         | 新增 `findLatestPendingDraft(...)`。                                                                                                                                             | 输入必须携带 `RequestContext`、`encounterId`、`patientId`、`actorId` 与 `correlationId`。                                                                     |
| PostgreSQL 查询  | `ai_draft` 以 tenant、clinic、patient、encounter 四元 scope 查询；仅返回没有 `ACCEPTED`、`MODIFIED` 或 `REJECTED` 终态审核事件的候选，按 `created_at DESC, id DESC` 限制为一条。 | 不读取跨 Encounter 或跨 patient 候选；不写 Note Draft、FHIR、ERP 或正式记录。                                                                                 |
| 审计             | 成功恢复候选时追加 `AI_DRAFT_RECOVERED_FOR_REVIEW` 审计事件，并带 actor、scope、run、draft、correlation 与候选 hash。                                                            | 审计不保存候选正文；空恢复结果不伪造候选。                                                                                                                    |
| HTTP API         | `GET /v1/encounters/:encounterId/ai-drafts/pending`。                                                                                                                            | 先解析可信 principal、执行 `AI_DRAFT_READ` 授权、读取受信 Encounter，再查仓储；未授权返回 `403 CLINICAL_ACCESS_FORBIDDEN`，无候选返回 `200 { draft: null }`。 |
| Doctor Workspace | `AiAssistant` 在 Encounter 挂载/切换时请求 pending 候选，恢复期间禁止生成以避免竞态。                                                                                            | 恢复失败只显示 AI 面板错误，不阻断 Manual Note Draft 的恢复或保存；切换 Encounter 时先清除旧 AI 候选和未提交叙述。                                            |

## 3. 用户工作流

> **刷新恢复不是自动临床操作。** 它只是将此前已生成、尚未审核的 AI Draft 再次显示给同一范围内的授权医生。

医生先用合成测试叙述生成候选。若页面刷新或 Doctor Workspace 重新挂载，前端读取该 Encounter 的 pending 端点，并将恢复候选显示为“等待医生审核”。此时手工 Note Draft 的 `subjective`、`objective`、`assessment` 与 `plan` 仍从其独立端点恢复，AI 恢复不会更改任何手工字段。医生必须点击审核动作；之后仍通过现有“显式应用到病历草稿”操作提交医生确认的字段。

没有 pending 候选时，API 明确返回空值，页面不展示虚构候选。恢复读取被拒绝时，AI 面板显示清晰错误；Provider 生成失败时，同样只影响 AI 面板。两种情况均不阻断手工病历草稿的保存路径。

## 4. 验证证据

| 验证项                    | 证据                                                                                                      | 结果   |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ------ |
| 生成 AI Draft             | Doctor Web 组件测试通过生成并将候选留在 AI 面板。                                                         | 通过。 |
| 刷新 / 重新进入 Encounter | 组件测试卸载并重新挂载同一 `DoctorWorkspacePanel`，通过 pending 端点恢复同一候选。                        | 通过。 |
| Draft / Note 隔离         | 恢复前后既有手工 `subjective` 与 `assessment` 未被候选污染；仅显式应用才调用原子 Apply 端点。             | 通过。 |
| 审核与应用                | 恢复候选先保持 `PENDING_REVIEW`，测试显式接受后再调用 Apply 端点。                                        | 通过。 |
| 不存在 Draft              | 路由测试返回 `200` 与 `draft: null`，不写 Note Draft。                                                    | 通过。 |
| 权限失败                  | 路由测试确认 `AI_DRAFT_READ` 被拒绝时返回 `403`，且仓储恢复查询不会调用；前端测试确认手工 Note 仍可保存。 | 通过。 |
| Provider 失败             | 前端测试确认 `AI_PROVIDER_UNAVAILABLE` 显示为 AI 降级错误，手工 Note 保存仍可用。                         | 通过。 |
| 静态与全量回归            | 全工作区 typecheck、Doctor Web 16 测试、Integration 27 文件 / 141 测试、全工作区 build 全部通过。         | 通过。 |

## 5. 风险、限制与决策

恢复读取不会保留候选到浏览器存储，不会引入轮询、WebSocket、队列、RAG、ASR、知识库或实时架构。当前策略选择“每个 Encounter 返回最新的 pending 候选”，以在最小 UI 上避免多个未审核候选的歧义；旧 pending 候选仍在 AI working layer，未删除或覆盖。

TD-04A-11 的**刷新恢复功能缺口**已经关闭。仍保留的非本次范围包括真实 PostgreSQL failure-injection E2E、生产 IAM、生产密钥治理、真实患者数据外发治理、真实平台连通与生产启用。本次不因恢复能力而提升 AI MVP 的验证等级。

## References

[1] [AI Draft domain and working-layer boundary](./services/integration/src/domain/ai-draft.ts)

[2] [Atomic Apply transaction contract](./services/integration/src/ports/ai-draft-repository.ts)

[3] [Repository constitution](./AGENTS.md)
