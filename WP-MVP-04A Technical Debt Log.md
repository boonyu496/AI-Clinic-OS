# WP-MVP-04A Technical Debt Log

| 项目 | 内容 |
|---|---|
| 工作包 | WP-MVP-04A AI 病历整理助手 Core MVP |
| 日期 | 2026-08-21 |
| 原则 | 下列项目被显式延后；它们不是本 MVP 已完成能力。 |

| 编号 | 延后项 | 原因 | 风险 | 建议处置前提 |
|---|---|---|---|---|
| TD-04A-01 | Data Egress Approval / DLP 平台 | 本阶段只授权合成数据验证，不授权生产患者数据外发。 | Sentinel 不能替代数据分类、脱敏、出境评估或生产审批。 | 法务/隐私/数据 owner 批准后，独立实现审批准入、脱敏与可撤销策略。 |
| TD-04A-02 | 生产 Secret Manager 与轮换演练 | 本地代码只定义环境变量接口。 | Key 注入、轮换、最小权限和访问审计未完成。 | 部署平台与安全 owner 指定密钥生命周期后实施。 |
| TD-04A-03 | Provider circuit breaker、配额、重试与遥测 | Core MVP 只映射 failure/timeout/rate-limit。 | 高峰期可能频繁失败或重试策略不一致。 | 先定义 operation metrics、预算、限流与不破坏人工流程的恢复模型。 |
| TD-04A-04 | AI application 与 Note Draft 的原子交接 | 现有仓储边界分离，应用先保存 Note Draft 再记录 AI application event。 | 极端故障可造成草稿已保存但 application audit 事件未写入。 | 架构审查后采用统一 transaction、outbox 或可对账补偿事件；不得无审查地重构临床草稿仓储。 |
| TD-04A-05 | 真 PostgreSQL migration/repository integration test | 当前定向证据覆盖 Adapter、application、route 与 UI；未在独立数据库中执行 0006 迁移。 | SQL 语义、索引和并发控制仍需真实数据库验证。 | 在受控临时 Postgres 环境执行 migration、repository scope/idempotency/concurrency 测试。 |
| TD-04A-06 | 真实 DeepSeek synthetic-only verification | 未获得可使用的运行时 Key 值；不得伪造集成成功。 | 官方契约、网络、模型名与限流真实行为仍未证明。 | 仅在受控 server secret 注入后运行单次 synthetic test，并把证明保存为不含原文/Key 的审计摘要。 |
| TD-04A-07 | Prompt 版本治理、评估集和红队 | 固定 `ai-note-structuring-v1` 仅为最小运行时常量。 | Prompt 修改可能影响安全输出，且无临床正确性评估。 | 另立 Prompt governance 与 clinical safety evaluation 工作包。 |
| TD-04A-08 | 多模型、RAG、知识库与 ASR | 明确不属于 Core MVP。 | 任何临时接入会扩大数据、证据、版权和临床风险。 | 新 ADR、数据所有权与 Evidence Policy 批准后另行实施。 |
| TD-04A-09 | 完整生产 IAM / RBAC 平台 | 当前复用最小 Doctor + Physician 授权目录。 | 真实身份提供方、审计读取授权与管理员治理未完成。 | 不得在 AI 功能中旁路；由身份工作包统一落地。 |
