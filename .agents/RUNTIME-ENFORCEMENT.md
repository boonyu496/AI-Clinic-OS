# Agent Runtime 强制执行蓝图与发布阻断（v2.0）

**当前状态：** 自动 Agent runtime 为 `DEFERRED`。它**不阻断当前建设阶段的受控工单与 CI 治理**；但在任何自动 Agent 执行、生产凭据、真实患者数据访问或外部正式写入启用前，仍是强制发布门。本仓库已经具备强制契约与静态检查，但尚未建设实际 Agent 执行器、持久任务存储、服务器身份认证、GateReceipt 验证、Artifact Store 或 runtime audit sink。因此，任何 Agent 都只能按需、人工驱动地协助开发；不得以本目录为依据启用后台自主任务、生产凭据、外部写入或自动发布。

## 1. 生产运行时最低组件

| 组件                      | 强制职责                                         | 不得省略的控制                                                   |
| ------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| Task Store                | 维护 WorkItem、状态机、因果链、分配、过期与撤销  | append-only 事件、tenant/clinic scope、版本/哈希、幂等、访问控制 |
| Identity & Policy Service | 认证人/服务主体，校验 RBAC/ABAC 与 scope proof   | 服务端资源归属检查；不信任前端/Agent 文本                        |
| GateReceipt Service       | 产生并验证人工批准/拒绝收据                      | 绑定 work item、scope、审批角色、证据版本、时间与撤销状态        |
| Agent Runner              | 读取 ExecutionTicket，发放短时最小能力           | path/capability allowlist、超时、取消、撤销、无默认生产凭据      |
| Secure Artifact Store     | 保存受控证据和必要敏感引用                       | 不把明文患者数据复制入任务消息；加密、访问日志和保留策略         |
| Validation Runner         | 以不同 principal 重跑验证                        | 实现/验证/审批/发布身份冲突检测与拒绝                            |
| Runtime Audit Sink        | 记录每次读取、执行、批准、拒绝、验证与外部副作用 | append-only、独立失败告警；高风险动作审计失败即失败              |

## 2. ExecutionTicket 服务端验证顺序

1. 验证 ticket 完整性、签名、未过期且未撤销；查找对应 TaskRequest 的因果链。
2. 验证 execution principal、assigned Agent 与 capability allowlist 匹配；允许路径不代表可访问任何数据。
3. 由策略服务验证 scope proof 中 tenant、clinic、subject、policy version、expiry 与实际资源归属一致。
4. 验证所需 GateReceipt 有效、未撤销且审批角色满足任务风险级别。
5. 比较实现、验证、审批与发布 principal。高风险/关键工作项的冲突直接拒绝。
6. 为每个动作写入 runtime audit。任何高风险动作审计写入失败则撤销/阻断，不执行外部副作用。
7. 只有上述全部成功后才签发短时执行 token；外部写入仍需业务服务自身状态机、幂等和对账控制。

## 3. 发布门

以下任一未实现/未验证，禁止把 Agent 用于生产：真实身份与 scope 服务、GateReceipt、持久任务存储、审计 sink、执行撤销、职责分离检查、外部副作用策略、故障/对账/回滚演练。静态 Schema 与 CI 能减少遗漏，但不能替代这些运行时控制。
