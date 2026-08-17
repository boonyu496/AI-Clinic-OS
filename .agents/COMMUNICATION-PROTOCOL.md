# Agent 通信、交接与升级协议（v2.0）

## 1. 拓扑与唯一责任

使用 **编排中心 + 版本化信封 + 服务端 ExecutionTicket**。编排 Agent 是工作项状态与依赖图的唯一权威；跨域协议先经领域契约确认，再由唯一写 owner 实施。下列高风险链不可分散归责：

| 链路                 | 设计 owner                          | 未来运行时唯一 owner            | 禁止替代                                     |
| -------------------- | ----------------------------------- | ------------------------------- | -------------------------------------------- |
| 患者候选与合并       | `identity-governance`               | `PatientIdentityMergeService`   | AI、UI、普通 API 或相似度算法直接合并        |
| 发药/库存/收费/对账  | `dispense-financial-reconciliation` | `DispenseFinancialOrchestrator` | API、adapter 或单独库存/付款回执决定最终成功 |
| Agent 执行与职责隔离 | `agent-runtime-assurance`           | 受控 Agent Runner + Task Store  | Markdown 规则、自报角色或 CI 日志声明独立性  |

## 2. 信封流与消费规则

```text
受控需求 → TASK_REQUEST → 领域/安全/权限契约 → ExecutionTicket（未来）
      → AgentOutput → 独立 ValidationReport → GateReceipt → ACCEPTED / BLOCKED
AI 仅产生 CandidateEnvelope（L0-L4） → UI 显示/医生确认 → 业务服务状态机
```

消费者必须拒绝：scope 缺失或 proof 失效、causation 不可解析、哈希不匹配、证据为空、审批计划与风险冲突、批准已过期、主体分离冲突、L5 AI 请求，以及未知 schema major 版本。任何拒绝都要生成去标识化审计事件与 `BLOCKED` 原因。

## 3. 冲突和失败

当 scope、领域契约、状态机、证据版本、审批或外部收据冲突时，冻结相关写路径。患者身份问题默认不合并；AI 问题默认 abstain；发药/库存/收费问题默认 `PENDING_RECONCILIATION`；授权/审计问题默认 `STOP_NO_WRITE`。编排 Agent 可以重新分配、要求证据或发起人工决策，但不能越过安全默认。

## 4. 当前运行模式

当前为 `defined_not_deployed`。JSON Schema、角色卡和 `scripts/check-governance.mjs` 仅在开发/CI 层实施静态门禁。正式启用任何自动 Agent 前，必须完成 [`RUNTIME-ENFORCEMENT.md`](RUNTIME-ENFORCEMENT.md) 的所有运行时组件并通过安全、隐私、临床与发布负责人验收。
