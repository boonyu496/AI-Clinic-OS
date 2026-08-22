# WP-MVP-04A Risk Log

| 项目         | 内容                                                |
| ------------ | --------------------------------------------------- |
| 工作包       | WP-MVP-04A AI 病历整理助手 Core MVP                 |
| 日期         | 2026-08-21                                          |
| 当前部署定位 | synthetic-only implementation；不得标记为生产可用。 |

## 风险与控制

| 风险                      | 失效模式                                                                          | 已实施控制                                                                                                     | 剩余风险 / 审查动作                                                                                           |
| ------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 外部数据外发              | 真实患者数据被发送至 DeepSeek。                                                   | 服务端合成 sentinel、`AI_SYNTHETIC_PROVIDER_ENABLED` 开关、development/test 环境限制、production 配置拒绝。    | Sentinel 不是生产 DLP 方案；真实患者数据外发必须由独立 Data Egress Approval、脱敏、合同与生产治理工作包批准。 |
| 密钥泄露                  | Key 进入浏览器、Git、日志或业务字段。                                             | 仅 `server.ts` 使用 `DEEPSEEK_API_KEY`；`.env.example` 无值；Adapter 不返回或记录 Key。                        | Secret Manager 注入、轮换、访问审计和部署平台策略尚未演练。                                                   |
| AI 超出临床边界           | 输出诊断、处方、治疗、剂量或计划。                                                | System Prompt、严格 JSON Schema、禁止字段检测、非 `stop`/无效输出阻断；模型无临床写端口。                      | 文本级逃逸检测是 MVP 控制，非完整临床 Safety Engine；需要独立安全评估和红队测试。                             |
| AI 自动进入记录           | 生成路由或 UI 隐式写入 Note Draft / FHIR。                                        | 应用服务不引用 Note Draft repository；生成路由测试断言零 Note Draft 写入；只有独立应用端点可保存医生提交字段。 | 应用后仍是 working-layer Note Draft；正式签署工作流尚未存在。                                                 |
| 未授权或跨范围访问        | 浏览器 header、Draft ID 或 Encounter ID 导致跨 tenant/clinic/patient 读取或修改。 | 先解析可信 principal 并授权，再查受信 Encounter；所有 repository 查询携带四元 scope。                          | 仍需真 PostgreSQL integration test 和生产 IAM Resolver 验证。                                                 |
| Provider 故障阻碍临床工作 | DeepSeek timeout、429、网络错误或 schema 错误让医生无法保存手工记录。             | 503/504/429/422 稳定错误、AI 失败不创建 Draft、手工 Note Draft 路径独立。                                      | 无 circuit breaker、配额观测或受控重试；下一阶段需制定降级运维策略。                                          |
| 审计缺口                  | 有 AI Run / Review，但无法还原必要条件或审计泄露正文。                            | `ai_run` 存 Provider/model/prompt version/hash/correlation；review/application 与 `ai_audit_event` 追加写入。  | 当前 Note Draft 写入与 AI application audit 不在同一跨表事务；需架构评估原子 outbox 或统一事务边界。          |
| 实际 Provider 行为未验证  | 没有受控 Key 时，开发人员把 fake 测试误称为真实集成验证。                         | Feature/Report 明确分离 unit/route/UI 证据与 runtime integration evidence。                                    | 需由有权环境注入 Key 后执行 synthetic-only verification，不得在本地文档中提前标记通过。                       |

## 停止条件

若发现真实患者内容、任何生产诊所路由、诊疗建议输出、未授权数据访问、AI 自动写入正式记录或 Key 泄露，必须立刻停用 `AI_SYNTHETIC_PROVIDER_ENABLED`、移除 AI 路由运行时依赖、保留审计证据，并通过 forward corrective migration 或独立安全 ADR 处理；不得删除历史记录以掩盖问题。

## Runtime Validation Closure Update（2026-08-21）

| 风险变化                      | 证据                                                                                                                                              | 当前状态                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 真实 Provider 未经验证        | 合成、非患者数据下的真实 `deepseek-chat` Adapter 调用已通过 HTTP、完成状态、JSON 解析、禁止字段及候选 Schema 验证。                               | **已降低；仅对 synthetic-only Adapter 验证关闭。** 不构成生产或真实患者数据授权。                              |
| 模型输出与严格 Schema 不兼容  | 第一次真实响应返回嵌套主诉对象，系统按 `INVALID_OUTPUT` 安全拒绝；随后强化 prompt 为平面 string/null 契约，并新增省略 null 字段规范化与回归测试。 | **已受控。** 不接受嵌套对象、数组或额外字段；后续模型/Prompt 改动仍必须复测。                                  |
| 迁移 SQL 仅在静态审阅中验证   | 在新建 PostgreSQL 16 空库实际执行 0001–0006；验证 AI 表、索引、外键、tenant 非空、scoped idempotency 与终态审核唯一性。                           | **已降低。** 生产容量、升级和回滚演练仍不在本次范围。                                                          |
| AI Apply 与 Note Draft 非原子 | 路由先提交 Note Draft，随后才在独立 AI repository transaction 中写 application review/audit。若第二步失败，会产生无 AI 应用证据的草稿。           | **仍为高优先级开放风险。** 不得声称 E2E/production ready；必须在独立已批准修复中引入共享事务并补失败恢复测试。 |

真实调用使用的临时服务端密钥未写入仓库、报告、数据库或普通日志；验证结束后不再驻留在会话环境中。

## Atomicity Closure Update（2026-08-21）

| 风险                                          | Closure 后状态             | 控制与剩余事项                                                                                                                          |
| --------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Note Draft 已保存但 AI application audit 缺失 | **已关闭为代码设计风险。** | 旧路由双提交已移除；Note Draft、Application Event 与 AI Audit 在同一 `PostgresSqlDatabase.transaction` 中写入，失败触发 rollback。      |
| AI Event 成功但 Note Draft 失败               | **已关闭为代码设计风险。** | Note Draft 在 Application Event 前执行；任一失败都使外层 transaction 不能 commit。                                                      |
| 重复 Apply 造成重复草稿或审计                 | **已受控。**               | 先锁定并查询 `APPLIED_TO_NOTE_DRAFT`；命中时返回稳定 `409 AI_DRAFT_ALREADY_APPLIED`，不触发 Note/Audit 写入。                           |
| 事务测试仅为受控 executor 恢复测试            | **仍需保留。**             | 已验证单一事务编排与 rollback 路径；在可用受控 PostgreSQL CI 环境补充 failure-injection E2E 后，方可将原子性验证提升为 `E2E-VERIFIED`。 |

本修复没有引入分布式事务或 Event Sourcing，也没有改变 AI Draft-only、医生显式确认、tenant scope、审计或正式记录边界。

## Release Integrity Closure Update（2026-08-22）

| 风险                                         | Closure 后状态                    | 控制与剩余事项                                                                                                                                                   |
| -------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 远程分支依赖本地未跟踪文件                   | **已在候选 clean clone 中关闭。** | 已将远程 `app.ts`/`server.ts` 静态引用的 WP-01-B1、01A、01B、02A、03A 模块闭包及相应回归测试恢复到候选交付树。锁定安装、类型检查、Integration 测试与构建均通过。 |
| 用空实现、optional import 或权限放宽修复构建 | **未采用。**                      | 恢复真实 default-deny 授权、未配置 Billing 降级、只读目录/库存/诊所管理实现；没有引入 permissive fallback。                                                      |
| 基础模块误被表述为 AI 功能扩张               | **受控。**                        | 报告将其归属到既有 WP-01-B1、01A、01B、02A、03A；AI Provider、AI Draft、临床能力与数据边界未变。                                                                 |
| 生产与 E2E 结论被过度提升                    | **仍为开放治理限制。**            | 本次只证明 fresh-clone 的安装、类型、Integration test 与 build；不证明真实患者数据、生产 IAM、真实外部系统、受控 PostgreSQL failure-injection E2E 或生产启用。   |

## Remote Release Verification Update（2026-08-22）

| 风险                       | 状态         | 控制与剩余事项                                                                                                                       |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 候选提交未实际进入远程分支 | **已关闭。** | 有效 GitHub 认证恢复后，`0358d1b` 以普通 fast-forward 进入 `delivery/p0-doctor-workspace`；GitHub API 回读远程 SHA 与候选 SHA 一致。 |
| 推送后仍依赖候选工作树     | **已关闭。** | 从更新远程创建的新克隆在独立锁定安装后通过 typecheck、Integration 27/138 与 build。                                                  |
| 推送通过被误读为生产批准   | **仍开放。** | 该证据仅覆盖版本完整性、构建和 Integration 自动化门禁；生产 IAM、真实平台、真实患者数据及 E2E 仍须独立批准与验证。                   |

## Final Closure Enhancement Update（2026-08-22）

| 风险                                               | 状态               | 控制与剩余事项                                                                                                           |
| -------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 刷新后恢复错误 Encounter / patient / clinic 的候选 | **已受控。**       | 路由先授权并解析受信 Encounter；仓储以 tenant/clinic/patient/encounter 四元 scope 查询。路由测试断言统一范围传递。       |
| 恢复行为绕过医生审核或自动写入 Note Draft          | **已受控。**       | 只返回 `PENDING_REVIEW` 候选；恢复不持有 Note 写端口，组件测试确认仅审核后才调用既有原子 Apply。                         |
| 空状态被伪装成候选或权限拒绝泄露候选存在性         | **已受控。**       | 无候选返回 `draft: null`；未授权在仓储调用前以 `403 CLINICAL_ACCESS_FORBIDDEN` fail-closed。                             |
| AI 恢复或 Provider 故障阻断人工工作                | **已受控。**       | UI 将失败限定为 AI 面板错误；组件测试确认 pending 恢复权限失败与 Provider 失败时仍可恢复/保存手工 Note Draft。           |
| 多个未审核候选的产品策略                           | **仍需治理确认。** | 当前最小策略只恢复最新 pending 候选，旧候选保持工作层历史且不删除；若需候选列表、归档/过期或并发工作流，应另立范围批准。 |
