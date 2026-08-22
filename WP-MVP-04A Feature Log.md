# WP-MVP-04A Feature Log

| 项目     | 内容                                                                       |
| -------- | -------------------------------------------------------------------------- |
| 工作包   | WP-MVP-04A AI 病历整理助手 Core MVP                                        |
| 日期     | 2026-08-21                                                                 |
| 实施状态 | **IMPLEMENTED — synthetic-only; pending architecture review**              |
| 事实层   | AI 工作层；Patient、Encounter 与正式临床事实未改变其 Medplum/FHIR 所有权。 |
| Provider | 仅服务端 `DeepSeekProviderAdapter`；未配置时 fail-closed。                 |

## 已实现能力

本切片实现了从 Doctor Workspace 到 AI 候选、医生审核、以及医生显式应用至既有工作层 Note Draft 的最小闭环。Provider 只能返回严格的事实整理候选，其 JSON 契约仅允许 `subjective`、`objective`、`limitations` 与固定 schema 版本；它不具有 Note Draft、FHIR、ERP、处方、库存或收费的依赖和写入权。

| 能力          | 已实现行为                                                                                        | 关键边界                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 生成候选      | `POST /v1/encounters/:encounterId/ai-drafts` 仅接受以 `Synthetic test only:` 开头的合成叙述。     | `AI_SYNTHETIC_PROVIDER_ENABLED` 仅可在 development/test 启用；生产环境配置即拒绝启动。            |
| DeepSeek 接入 | 原生 `fetch` 的服务端 Adapter，支持 JSON-only 请求、超时、429、非 2xx、无效 JSON 与禁止字段处理。 | `DEEPSEEK_API_KEY` 仅从服务端环境读取；没有前端、数据库业务字段、日志或 Git 路径。                |
| 工作层记录    | 加性迁移创建 `ai_run`、`ai_draft`、`ai_review_event` 与 `ai_audit_event`。                        | scope 固定为 tenant/clinic/patient/encounter；Run 保存 hash 和最小元数据，不保存原始请求。        |
| 医生审核      | 支持 `ACCEPTED`、`MODIFIED`、`REJECTED` 追加事件。                                                | 终态审核不可被覆盖；拒绝不调用 Note Draft 保存。                                                  |
| 显式应用      | 仅审核接受后的 Draft 可调用 `apply-to-note-draft`；浏览器提交医生确认的 Note Draft 字段。         | Provider/生成 API 不持有 `EncounterNoteRepository`；AI 不会自动映射或写入 Note Draft。            |
| 医生端 UI     | 新增 “AI 病历整理候选”独立面板、限制说明、文本状态、审核及显式应用控件。                          | 明示“仅候选 · 不会自动写入病历”；诊断、处方、治疗、剂量和正式签署均不在功能中。                   |
| 权限与审计    | 新增 `AI_DRAFT_GENERATE`、`READ`、`REVIEW`、`APPLY_TO_NOTE` 四个 Encounter-scoped action。        | 仅 active Doctor + Physician qualification；授权发生在 gateway、repository 和 Provider 调用之前。 |

## 用户可见行为

医生可在当前接诊的手工病历草稿中打开 AI 候选面板，并只能对合成测试叙述生成事实性候选。界面会显示候选所含限制、`DRAFT ONLY` 语义和审核状态。医生必须点击接受、修改后接受或拒绝；只有接受后的候选才会显示“显式应用到病历草稿”操作。应用时，医生确认的结构化病历字段再通过既有 Note Draft 保存端点写入工作层，且仍显示为未签署草稿。

## 已验证证据

新增 Adapter、应用服务与路由的 13 个定向自动化测试均已通过；UI 的 AI 候选审核与显式应用测试已单独通过。Integration 与 Doctor Web 的 TypeScript `--noEmit` 类型检查也已通过。

### Runtime Validation Closure（2026-08-21）

| 运行验证               | 结果                         | 说明                                                                                                                                            |
| ---------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 真实 DeepSeek 合成调用 | **通过**                     | 临时服务端子进程注入 Key 后，`DeepSeekProviderAdapter` 对 `deepseek-chat` 的真实调用通过 JSON、禁止字段和候选 Schema 检验；未使用真实患者数据。 |
| Provider 兼容性修复    | **已实施并回归通过**         | 真实模型曾省略 null 字段并输出嵌套候选；系统先安全拒绝，随后强化平面 JSON 提示并将省略的 null 字段规范化为 `null`，未扩大允许字段。             |
| 空 PostgreSQL 迁移     | **通过**                     | PostgreSQL 16 空库依次执行 0001–0006，AI 表、scope、唯一索引、外键与单一终态审核约束均有归档证据。                                              |
| 完整 Integration 回归  | **通过**                     | 清理临时真实调用用例后，完整 Vitest 为 27 个文件 / 138 项测试通过。                                                                             |
| 单事务 Apply           | **未通过；已确认为架构缺口** | Note Draft 保存与 AI application event/audit 仍为两个独立事务；详见 Runtime Validation Report 与 TD-04A-04。                                    |

完整证据见 [`WP-MVP-04A Runtime Validation Report.md`](./WP-MVP-04A%20Runtime%20Validation%20Report.md) 和 [`WP-MVP-04A Fresh PostgreSQL Migration Evidence.txt`](./WP-MVP-04A%20Fresh%20PostgreSQL%20Migration%20Evidence.txt)。

## Atomicity Closure Update（2026-08-21）

| 能力               | 当前状态   | 证据                                                                                                                             |
| ------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 原子 Apply Command | **已实现** | Apply 路由只调用 `AiDraftApplicationService.applyReviewedAiDraftToNoteDraft`；应用服务委托 `AtomicApplyReviewedAiDraftPort`。    |
| 单一事务边界       | **已实现** | 同一 `PostgresSqlDatabase.transaction` 覆盖已审核 Draft 锁定、医生确认的 Note Draft 保存、Application Review Event 与 AI Audit。 |
| 成功路径           | **已测试** | 四项原子 Apply 测试证明单次 commit 包含 Note Draft、Event 与 Audit。                                                             |
| Note 保存失败      | **已测试** | 抛错后无 Event/Audit 写入且 transaction rollback。                                                                               |
| AI Audit 写入失败  | **已测试** | Note Draft 与 Application Event 均不提交，transaction rollback。                                                                 |
| 重复 Apply         | **已测试** | 已存在 `APPLIED_TO_NOTE_DRAFT` 时返回 `409 AI_DRAFT_ALREADY_APPLIED`，不写 Note/Audit。                                          |

这项修复没有增加 AI 能力、改变 Schema、放宽临床安全边界或修改正式病历；完整说明见 [`WP-MVP-04A Atomicity Fix Report.md`](./WP-MVP-04A%20Atomicity%20Fix%20Report.md)。

## Release Integrity Closure Update（2026-08-22）

| 交付能力             | 状态       | 证据与边界                                                                                                                                  |
| -------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean-clone 可复现性 | **已验证** | 从远程目标分支创建的全新克隆在恢复组合根已引用的既有模块闭包后，完成锁定依赖安装、全工作区类型检查、Integration 全量测试及构建。            |
| 授权基础完整性       | **已恢复** | 将 WP-01-B1 的 default-deny 授权领域、服务端口、可信 principal 契约和同步测试纳入版本候选；不实现生产 IAM。                                 |
| 既有非 AI 路由闭包   | **已恢复** | 目标组合根已经注册的 Drug Catalog、Inventory Status、Billing Contract Shell 和只读 Clinic Admin 实现/测试已恢复；未新增行为或扩大产品范围。 |
| AI Assistant 边界    | **未改变** | DeepSeek Provider、AI Draft、医生审核、显式原子应用、审计、synthetic-only 与 Draft-only 限制未修改。                                        |

详细原因、文件归属与 clean-clone 证据见 [`WP-MVP-04A Release Integrity Report.md`](./WP-MVP-04A%20Release%20Integrity%20Report.md)。

## Remote Release Verification Update（2026-08-22）

| 发布门禁                            | 状态       | 证据                                                                                                               |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------ |
| 普通远程推送                        | **通过**   | `0358d1b` 以 fast-forward 从 `95ea596` 推送至 `delivery/p0-doctor-workspace`；无 force、rebase、amend 或历史改写。 |
| 发布后 fresh clone                  | **通过**   | 新克隆的分支 head 为 `0358d1bf284468e32afdc47b6184a0cb5ebb5bd5`，不依赖候选工作树或本地未跟踪文件。                |
| 可复现 install/typecheck/test/build | **通过**   | 锁定安装、全工作区类型检查、Integration 27 文件 / 138 测试、全工作区生产构建均通过。                               |
| AI Assistant 行为                   | **未改变** | 远程发布验证仅确认基础模块闭包和构建完整性；不新增或放宽 AI 能力、临床行为或数据外发边界。                         |

完整证据见 [`WP-MVP-04A Remote Release Verification Report.md`](./WP-MVP-04A%20Remote%20Release%20Verification%20Report.md)。

## Final Closure Enhancement Update（2026-08-22）

| 能力                      | 状态               | 行为与边界                                                                                                            |
| ------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Pending AI Draft 刷新恢复 | **已实现并测试。** | Doctor Workspace 挂载或重新进入相同 Encounter 时，读取最新 `PENDING_REVIEW` AI Draft；空结果不展示候选。              |
| 恢复范围与权限            | **已实现并测试。** | 端点先执行可信身份、`AI_DRAFT_READ` 与受信 Encounter 校验；仓储强制 tenant/clinic/patient/encounter scope。           |
| 恢复审计                  | **已实现。**       | 成功恢复候选追加 `AI_DRAFT_RECOVERED_FOR_REVIEW`，记录 actor、scope、run/draft、correlation 与 hash，不保存候选正文。 |
| AI / Note Draft 隔离      | **已验证。**       | 恢复不会修改手工 Note Draft；只有医生审核后调用既有原子 Apply 才会保存医生确认的 Note 字段。                          |
| 降级                      | **已验证。**       | 无候选返回空值；权限或 Provider 失败仅显示 AI 面板错误，手工病历恢复与保存仍可用。                                    |

完整设计与证据见 [`WP-MVP-04A Final Closure Enhancement Report.md`](./WP-MVP-04A%20Final%20Closure%20Enhancement%20Report.md)。
