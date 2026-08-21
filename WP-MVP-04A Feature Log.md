# WP-MVP-04A Feature Log

| 项目 | 内容 |
|---|---|
| 工作包 | WP-MVP-04A AI 病历整理助手 Core MVP |
| 日期 | 2026-08-21 |
| 实施状态 | **IMPLEMENTED — synthetic-only; pending architecture review** |
| 事实层 | AI 工作层；Patient、Encounter 与正式临床事实未改变其 Medplum/FHIR 所有权。 |
| Provider | 仅服务端 `DeepSeekProviderAdapter`；未配置时 fail-closed。 |

## 已实现能力

本切片实现了从 Doctor Workspace 到 AI 候选、医生审核、以及医生显式应用至既有工作层 Note Draft 的最小闭环。Provider 只能返回严格的事实整理候选，其 JSON 契约仅允许 `subjective`、`objective`、`limitations` 与固定 schema 版本；它不具有 Note Draft、FHIR、ERP、处方、库存或收费的依赖和写入权。

| 能力 | 已实现行为 | 关键边界 |
|---|---|---|
| 生成候选 | `POST /v1/encounters/:encounterId/ai-drafts` 仅接受以 `Synthetic test only:` 开头的合成叙述。 | `AI_SYNTHETIC_PROVIDER_ENABLED` 仅可在 development/test 启用；生产环境配置即拒绝启动。 |
| DeepSeek 接入 | 原生 `fetch` 的服务端 Adapter，支持 JSON-only 请求、超时、429、非 2xx、无效 JSON 与禁止字段处理。 | `DEEPSEEK_API_KEY` 仅从服务端环境读取；没有前端、数据库业务字段、日志或 Git 路径。 |
| 工作层记录 | 加性迁移创建 `ai_run`、`ai_draft`、`ai_review_event` 与 `ai_audit_event`。 | scope 固定为 tenant/clinic/patient/encounter；Run 保存 hash 和最小元数据，不保存原始请求。 |
| 医生审核 | 支持 `ACCEPTED`、`MODIFIED`、`REJECTED` 追加事件。 | 终态审核不可被覆盖；拒绝不调用 Note Draft 保存。 |
| 显式应用 | 仅审核接受后的 Draft 可调用 `apply-to-note-draft`；浏览器提交医生确认的 Note Draft 字段。 | Provider/生成 API 不持有 `EncounterNoteRepository`；AI 不会自动映射或写入 Note Draft。 |
| 医生端 UI | 新增 “AI 病历整理候选”独立面板、限制说明、文本状态、审核及显式应用控件。 | 明示“仅候选 · 不会自动写入病历”；诊断、处方、治疗、剂量和正式签署均不在功能中。 |
| 权限与审计 | 新增 `AI_DRAFT_GENERATE`、`READ`、`REVIEW`、`APPLY_TO_NOTE` 四个 Encounter-scoped action。 | 仅 active Doctor + Physician qualification；授权发生在 gateway、repository 和 Provider 调用之前。 |

## 用户可见行为

医生可在当前接诊的手工病历草稿中打开 AI 候选面板，并只能对合成测试叙述生成事实性候选。界面会显示候选所含限制、`DRAFT ONLY` 语义和审核状态。医生必须点击接受、修改后接受或拒绝；只有接受后的候选才会显示“显式应用到病历草稿”操作。应用时，医生确认的结构化病历字段再通过既有 Note Draft 保存端点写入工作层，且仍显示为未签署草稿。

## 已验证证据

新增 Adapter、应用服务与路由的 13 个定向自动化测试均已通过；UI 的 AI 候选审核与显式应用测试已单独通过。Integration 与 Doctor Web 的 TypeScript `--noEmit` 类型检查也已通过。真实 DeepSeek 运行时验证仍取决于受控 `DEEPSEEK_API_KEY` 的实际注入，不能在缺少密钥时宣称已完成。
