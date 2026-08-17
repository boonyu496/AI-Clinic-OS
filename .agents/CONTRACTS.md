# Agent 输入、输出、范围与证据契约（v2.0）

本项目使用类型化、可审计的协作信封。所有字段的“存在”只是第一层；未来运行时还必须由受控任务存储、身份服务和策略服务验证签名、时效、scope 绑定和职责分离。**Markdown、文件路径、Agent 自我声明或前端参数均不构成授权。**

## 1. 每条消息必须具备的强制控制

| 控制项             | 强制字段                                                            | 运行时强制方式                                          | 失败时安全默认                             |
| ------------------ | ------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------ |
| 因果与完整性       | `message_id`、`correlation_id`、`causation_id`、`integrity_sha256`  | 任务存储验证因果链和内容哈希                            | 拒绝消费消息                               |
| tenant/clinic 范围 | `scope.scope_type`、`tenant_id`、`clinic_id`、`authorization_proof` | 服务端校验签名 proof、角色、时效、scope hash 与资源归属 | 拒绝读取和正式写入                         |
| 证据               | `evidence` 至少一项；决策另有 `decision_evidence`                   | 验证引用可读、哈希一致、分类合规                        | 转为 `BLOCKED`                             |
| 人工门禁           | `approval_plan`；高/关键风险不得为 `NOT_REQUIRED`                   | GateReceipt 绑定 work item、scope、审批人、时间与决策   | `STOP_NO_WRITE` / `PENDING_RECONCILIATION` |
| 输出审批状态       | `approval_status`、高风险候选的 GateReceipt                         | 校验已批准状态与收据一致                                | 不得宣称实现候选已可接受                   |
| 职责分离           | `segregation_attestation` 或 `ExecutionTicket` 中三类主体引用       | 运行时比较不可伪造的 principal identity                 | 拒绝执行/验证/发布                         |

即使是全局代码治理任务也不能省略 scope：使用 `scope_type=PROJECT` 且 `tenant_id=GLOBAL`、`clinic_id=GLOBAL`。真实业务任务只能使用 `TENANT` 或 `CLINIC`，并提交服务端可验证的授权证明。`GLOBAL` 绝不能用于读取或写入实际患者、临床、库存或账务资源。

## 2. 版本化消息类型

| 类型                 | Schema                                      | 用途                                   | 高风险附加条件                                                       |
| -------------------- | ------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------- |
| `TASK_REQUEST`       | `schemas/task-request.schema.json`          | 编排后下发的唯一工作包                 | 明确审批计划、范围证明、失败默认和允许路径                           |
| `AGENT_OUTPUT`       | `schemas/agent-output.schema.json`          | Agent 交接的实现/设计候选              | `IMPLEMENTED_CANDIDATE` 必须有已批准状态、证据与非冲突职责分离       |
| `DECISION_REQUIRED`  | `schemas/decision-request.schema.json`      | 不可由 Agent 代决的事项                | 至少两个选择及患者安全、合规、运营影响；超时维持安全默认             |
| `CANDIDATE_ENVELOPE` | `schemas/ai-candidate-envelope.schema.json` | AI L0-L4 受限输出                      | L3/L4 必有证据卡与安全评估；L5 不在 enum 中                          |
| `EXECUTION_TICKET`   | `schemas/execution-ticket.schema.json`      | 未来服务端授权单次、限时、最小权限运行 | 真实身份、scope、审批、能力 allowlist、任务/审计存储及职责分离均必填 |

## 3. 身份治理的唯一执行契约

患者匹配的输出只能是候选或人工核验结论。人工合并须由 `PATIENT_IDENTITY_STEWARD` 在加强认证后批准；未来仅 `PatientIdentityMergeService` 可执行实际合并。执行前必须验证同 tenant/clinic scope、候选依据、合并原因、受保护的已签署记录处理方案、反合并/补偿计划和 append-only 审计。任何不满足条件的请求默认 `STOP_NO_WRITE`。

## 4. 发药—库存—收费唯一闭环契约

`DispenseFinancialOrchestrator` 是唯一的最终状态拥有者，使用同一 `transaction_id` 与 idempotency key 关联：已签署处方、安全评估、库存/质量与 FEFO 分配、实际发药、库存账本、收费意图、付款回执、审计事件和对账结果。任何子状态未知、半成功或金额/数量不匹配时，整个交易仅能是 `PENDING_RECONCILIATION`，不可向 UI 或下游宣称已发药/已扣库/已收费。

## 5. 证据与声明规则

`IMPLEMENTED_CANDIDATE` 不等于已测试或已发布。`ValidationReport` 只能由具有不同运行时 principal 的验证主体产出；`ReleaseGate` 还需符合人工审批计划。当前项目尚未部署 Agent runtime，因此任何“独立验证”只能作为文档和 CI 静态检查证据，不能作为自动化生产执行的授权。
