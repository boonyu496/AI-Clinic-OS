# AI Clinic OS Agent Governance（v2.0）

**状态：** `construction_governance_active`。当前采用 **受控工单与 CI 门禁**；自动 Agent runtime 已延后，未启用。本目录定义生产级 Agent 协作的强制契约、唯一责任、scope、AI 分层、审批与验证门禁，但不会启动后台自主 Agent，不会连接生产系统，不会赋予真实患者数据或外部写入权限。

> 临床安全、适用法律/监管义务和根目录 `AGENTS.md` 的不可协商规则优先于本目录。发生冲突、证据不足或 scope/审计不可用时，必须停止并使用安全默认值。

## 文件导航

| 文件/目录                      | 用途                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `registry.json`                | 13 个 Agent 的机器可读角色、路径、输入输出和唯一责任。                                |
| `agents/*.agent.md`            | 单角色操作卡；每张卡含输入/输出、边界、升级与完成定义。                               |
| `CONTRACTS.md`                 | v2.0 强制因果、范围、证据、人工门禁、身份和闭环契约。                                 |
| `AI-CAPABILITY-LEVELS.md`      | L0-L5 分层、UI 状态与 L5 永久禁止规则。                                               |
| `RUNTIME-ENFORCEMENT.md`       | 未来自动 Agent runtime 的强制控制；不阻断当前建设期治理，但阻断自动/生产 Agent 执行。 |
| `work-items/`                  | 去标识化建设工单与独立验证报告的结构化证据链。                                        |
| `REPOSITORY-HOST-SETUP.md`     | 管理员必须完成的分支保护、必需检查和独立审阅配置。                                    |
| `schemas/*.schema.json`        | Task、Output、Decision、AI Candidate 和 ExecutionTicket Schema。                      |
| `scripts/check-governance.mjs` | 无外部依赖的静态门禁；由根 `pnpm verify` 调用。                                       |
| `templates/*.json`             | 无真实数据的正反例/交接模板。                                                         |

## 关键补强

- 所有消息有 `causation_id`、scope、证据、审批计划和哈希；高/关键风险任务不能省略人工门禁。
- `tenant_id` 与 `clinic_id` 永远显式存在；真实业务 scope 还须服务端验证 proof。全局代码任务只能用 `GLOBAL/GLOBAL`，且不得触达业务数据。
- 新增 `identity-governance`：人工审批由 `PATIENT_IDENTITY_STEWARD`，实际合并只能由 `PatientIdentityMergeService`。
- 新增 `dispense-financial-reconciliation`：`DispenseFinancialOrchestrator` 是处方、发药、扣库、收费和对账的唯一最终状态 owner。
- L0-L4 对应严格的 CandidateEnvelope 和 UI/审批条件；L5 被 Schema、UI、服务端策略和 Agent 卡共同禁止。
- 新增 `agent-runtime-assurance` 与 ExecutionTicket；当前未部署，因此将自动运行/生产访问明确列为发布阻断。

## 使用顺序

1. 编排 Agent 创建通过 Schema 校验的 TaskRequest，并绑定明确的 tenant/clinic scope、审批计划和安全默认。
2. 领域、安全、权限和集成 Agent 先产出版本化契约；高风险链必须遵守唯一 owner。
3. 实现候选生成 AgentOutput；其证据、审批状态和职责隔离均必须完整。
4. 验证 Agent 独立验证；在实际 runtime 未上线前，其“独立”仅是 CI/人工流程，不可误称为服务端强制。
5. 在启用自动 Agent 前，先实施并验收 Runtime Enforcement 蓝图。

## 建设阶段执行模式

当前项目选择 **受控工单与 CI 门禁**。每一建设变更使用 WorkItem 关联 TaskRequest、AgentOutput 和 ValidationReport；高/关键风险增加人工 GateRecord 和实施/验证/审批主体分离声明。CI 会验证结构、范围、主体声明与证据完整性。它不启动后台 Agent，也不代表系统进入运营阶段。
