# WP-MVP-04A Implementation Report

| 项目         | 内容                                                     |
| ------------ | -------------------------------------------------------- |
| 工作包       | WP-MVP-04A AI 病历整理助手 Core MVP                      |
| 完成日期     | 2026-08-21                                               |
| 实施状态     | **代码完成；等待架构审查；不具备生产启用资格**           |
| 授权数据范围 | 合成、非患者数据；development/test only。                |
| 正式记录影响 | 无。AI 只生成 Draft；应用目标也是现有未签署 Note Draft。 |

## 1. 交付范围

实现链路为：**Doctor Workspace → AI Assistant → `AIProvider` → `DeepSeekProviderAdapter` → `AI_Run` / `AI_Draft` → Doctor Review → explicit Apply to Note Draft**。实现遵循“先授权、再 trusted Encounter、再工作层/Provider”的顺序，Provider-specific 细节未进入 domain 或 UI。

| 层                     | 已交付变更                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain / Authorization | `ai-draft.ts` 严格候选与审核契约；新增四个 Doctor + Physician + Encounter scoped AI actions。                                                                            |
| Application / Ports    | `AiDraftApplicationService`、`AiProvider`、`AiDraftRepository`；生成用例没有 Note Draft、FHIR 或 ERP 写依赖。                                                            |
| DeepSeek               | 服务端原生 `fetch` Adapter；JSON-only、15 秒默认超时、429/网络/无效 JSON/禁止字段映射。                                                                                  |
| Persistence            | `0006_create_ai_draft_working_layer.sql`，新增 `ai_run`、`ai_draft`、`ai_review_event`、`ai_audit_event`；精确 scope、幂等键 hash、候选 hash、append-only review/audit。 |
| HTTP                   | 生成、详情、审核、显式应用四类 API；稳定错误信封；未配置时 503。                                                                                                         |
| Runtime                | 环境 schema、server composition 与 `.env.example`；`DEEPSEEK_API_KEY` 只在服务端读取。                                                                                   |
| Doctor Web             | 类型化 API client、独立 AI Draft-only 面板、限制提示、审核操作与显式应用操作。                                                                                           |
| Governance             | Implementation Plan、Feature Log、Risk Log、Technical Debt Log、Decision Log。                                                                                           |

## 2. 安全和数据边界核验

| 不变量                                 | 实现证据                                                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Key 不进入前端 / Git / 日志 / 业务字段 | Key 仅在 `server.ts` 注入 Adapter；客户端无 Provider 配置；`.env.example` 只有空变量名和禁止说明。                            |
| AI 只产生 Draft                        | DTO 固定 `draftOnly: true`、`formalState: "blocked"`；生成 API 无 Note Draft repository 调用。                                |
| 禁止诊疗输出                           | Schema 不含 assessment/diagnosis/medication/dose/treatment/plan/prescription/recommendation；Adapter 检测顶层禁止字段并阻断。 |
| 医生审核与应用                         | `ACCEPTED`/`MODIFIED`/`REJECTED` 追加事件；应用端点拒绝未审核 Draft。                                                         |
| AI 不能直写 Note                       | 只有 explicit apply endpoint 可使用 `EncounterNoteRepository.saveDraft`，并且由浏览器提交医生确认字段。                       |
| Scope / audit                          | Run、Draft、Review、Audit 均有 tenant/clinic/patient/encounter；route 先授权；每步携带 correlation ID。                       |
| 人工流程不被阻断                       | Provider failure 返回稳定降级错误；既有手工 Note Draft 读写路径未依赖 AI。                                                    |

## 3. 验证证据

| 验证项                                        | 结果               | 证据                                                                                                   |
| --------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| Integration TypeScript                        | **通过**           | `tsc -p services/integration/tsconfig.json --noEmit`。                                                 |
| Doctor Web TypeScript                         | **通过**           | `tsc -p apps/doctor-web/tsconfig.json --noEmit`。                                                      |
| DeepSeek Adapter 定向测试                     | **通过，5 tests**  | 成功 JSON、429、timeout、无效 JSON、禁止诊断/药物/剂量/治疗字段。                                      |
| AI Application Service 定向测试               | **通过，5 tests**  | 成功仅创建 Draft；Provider unavailable、timeout、rate-limit、invalid output 均记录失败且不创建 Draft。 |
| AI Route 定向测试                             | **通过，3 tests**  | 生成零 Note Draft 写入；医生拒绝；修改后审核再显式应用。                                               |
| Doctor Web AI UI 测试                         | **通过，1 test**   | 候选与手工草稿分离；修改后接受；显式 apply 调用专用端点，不调用普通 Note Draft PUT。                   |
| 合计新增定向后端测试                          | **通过，13 tests** | Adapter + application + route。                                                                        |
| 实际 DeepSeek runtime call                    | **未验证**         | 当前未报告已注入的受控 `DEEPSEEK_API_KEY`；不得将 fake/contract 测试宣传为真实调用验证。               |
| PostgreSQL migration / repository integration | **未验证**         | 尚未在受控临时 Postgres 执行 0006；记录为 TD-04A-05。                                                  |

## 4. 有意不实现的内容

本工作包未实现也未暗中启用：真实患者数据外发、生产诊所开关、自动诊断、处方、治疗或剂量建议、正式病历写入、签署、RAG、医学知识库、Prompt 后台、多模型路由、Data Egress Approval 平台、完整 RBAC/IAM 平台或医保/收费流程。

## 5. 架构审查请求

请架构审查重点确认以下问题：第一，`AI_Run` 至 `Note Draft` 应用事件的跨仓储原子性策略；第二，真实 PostgreSQL migration 的 scope、索引和幂等约束；第三，受控 server secret 注入后的 synthetic-only DeepSeek runtime verification；第四，任何未来扩大为真实患者数据或生产 AI 的独立数据外发、隐私、临床安全和治理 ADR。除非这些后续门禁得到独立批准，本工作包必须维持 synthetic-only、非生产状态。
