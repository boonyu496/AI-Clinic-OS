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
| TD-04A-04 | AI application 与 Note Draft 的原子交接 | **已于 Atomicity Closure 实现。** 原子 Apply Port 在同一 `PostgresSqlDatabase.transaction` 中执行 Note Draft、Application Event 与 AI Audit。 | 设计层面的双提交窗口已移除。 | 保留为完成记录；后续可在真实 PostgreSQL CI 中做失败注入，以取得更高验证等级。 |
| TD-04A-05 | PostgreSQL migration/repository integration evidence | **已于 Runtime Validation Closure 完成。** 空 PostgreSQL 16 实例实际执行 0001–0006，并验证 AI 结构、scope、idempotency、外键和终态审核约束。 | 不替代生产容量、回滚和升级演练。 | 在生产变更流程中补容量、升级/回滚与权限最小化演练。 |
| TD-04A-06 | 真实 DeepSeek synthetic-only verification | **已于 Runtime Validation Closure 完成。** 单次临时服务端进程调用真实 `deepseek-chat`，结果通过结构和禁止字段校验。 | 仅证明 synthetic-only Adapter；不证明生产 Secret 管理、真实患者数据治理或临床正确性。 | 后续任何模型/Prompt 版本变化使用受控合成评估集重复验证；不要将本结果扩展为生产批准。 |
| TD-04A-07 | Prompt 版本治理、评估集和红队 | 固定 `ai-note-structuring-v1` 仅为最小运行时常量。 | Prompt 修改可能影响安全输出，且无临床正确性评估。 | 另立 Prompt governance 与 clinical safety evaluation 工作包。 |
| TD-04A-08 | 多模型、RAG、知识库与 ASR | 明确不属于 Core MVP。 | 任何临时接入会扩大数据、证据、版权和临床风险。 | 新 ADR、数据所有权与 Evidence Policy 批准后另行实施。 |
| TD-04A-09 | 完整生产 IAM / RBAC 平台 | 当前复用最小 Doctor + Physician 授权目录。 | 真实身份提供方、审计读取授权与管理员治理未完成。 | 不得在 AI 功能中旁路；由身份工作包统一落地。 |
| TD-04A-10 | 原子 Apply 的真实 PostgreSQL failure-injection E2E | 本次以受控 transactional executor 验证同一事务编排和两类 rollback；未在 CI 数据库注入 SQL 写失败。 | 验证等级为 `TESTED`，尚不应表述为原子性 `E2E-VERIFIED`。 | 在隔离 PostgreSQL CI 中对 Note insert 与 AI audit insert 注入失败，断言数据库无 Note/Event/Audit 残留。 |
