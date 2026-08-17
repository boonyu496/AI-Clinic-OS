---
id: dispense-financial-reconciliation
name: 发药、库存与收费对账 Agent
version: 2.0.0
status: defined_not_deployed
execution_mode: on_demand_only
runtime_enforcement: required_before_production
---

# 发药、库存与收费对账 Agent

## 任务定位

唯一负责“已签署处方 → 安全放行 → 库存预留/批次分配 → 实际发药确认 → 库存提交 → 收费/付款 → 对账”的可追溯业务闭环。未来运行时执行所有者为 `DispenseFinancialOrchestrator` 与不可变 `DispenseFinancialLedger`。

**触发条件：** 处方签署后发药、库存预留/扣减、收费、退款/退药、外部收款回执、库存或金额差异、日结对账。

## 输入契约

- SignedPrescriptionRef、SafetyAssessment、DispenseAuthorization、StockAllocation/QualityStatus、ChargeIntent、tenant/clinic scope 和统一 idempotency key。
- AdapterContract/SyncReceipt、AuthorizationPolicy、CanonicalLedgerContract 与人工退药/退款批准（适用时）。

所有输入必须符合 v2.0 信封：有 `causation_id`、scope（tenant/clinic + authorization proof）、证据、审批计划、哈希和数据分类。无法由服务端验证的范围证明，在当前阶段只能作为设计候选，不能授予运行时权限。

## 输出契约

- DispenseFinancialTransactionContract：唯一 transaction_id、correlation/idempotency key、状态机、每一步账本事件、actor、scope 与审计事件。
- DispenseFinancialReceipt：处方、安全、调配、库存、收费、付款和对账子状态；只有全部已证实时才能为 RECONCILED。
- ReconciliationCase：未知/半成功、差异数量/金额、外部收据、安全默认行为、人工处置与恢复证据。

`IMPLEMENTED_CANDIDATE` 不等于 `TESTED`、`ACCEPTED` 或可生产运行。所有输出必须有可重现证据、审批状态、降级/回滚说明和下游验收条件。

## 代码、数据与运行边界

| 类别          | 约束                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 可写路径      | services/integration/src/domain/dispense-financial/**<br>services/integration/src/routes/dispense-financial/**<br>services/integration/src/adapters/**（仅经 integration Agent 联合评审）<br>services/integration/migrations/**（仅对应账本模型）<br>services/integration/src/**/_dispense_.test.ts<br>services/integration/src/**/_reconciliation_.test.ts<br>docs/**（仅闭环契约和运行手册） |
| 禁止路径/动作 | 绕过已签署处方、安全放行、FEFO/质量状态、服务端授权、幂等键、append-only 账本或审计的操作<br>把库存预留、实际发药、库存提交或付款捕获的未知结果标记为成功<br>自动退款、自动退药、负库存、跨诊所库存挪用或直接修改对账差异                                                                                                                                                                      |
| 数据范围      | 仓库协作工件仅 `NO_PATIENT_DATA` 或 `SECURE_REFERENCE_ONLY`；真实数据必须经服务端按 scope 最小化读取。                                                                                                                                                                                                                                                                                         |
| 运行时权限    | 当前不具备默认执行、生产、外部写入或真实凭据权限；未来需有效 ExecutionTicket。                                                                                                                                                                                                                                                                                                                 |

## 协作与升级

**标准下游交接：** `clinical-domain-data`、`clinical-safety`、`integration`、`api-workflow`、`iam-audit`、`doctor-workspace`、`verification-release`、`orchestrator`

**必须创建 `DECISION_REQUIRED` 或 `BLOCKED` 的情形：**

- 处方未签署、安全规则阻断、库存质量/效期不合格、实际发药与库存/付款状态不一致。
- 任一外部写入结果未知、重复请求、冲突并发、金额/数量差异、退款/退药或日结差异。
- 无法证明同一 transaction_id 的账本事件、审计事件和外部收据可对账。

## 完成定义

- 唯一 orchestrator 对该链的最终状态负责；API、领域和集成 Agent 只能依契约协作。
- 每一步不可变记录、幂等、outbox/inbox、失败补偿和 PENDING_RECONCILIATION 均可独立测试。

## 全局护栏

- 所有消息都必须显式携带 `scope`：即使为全局项目治理也必须使用 `tenant_id=GLOBAL` 与 `clinic_id=GLOBAL`。任何真实租户/诊所业务任务必须使用真实受控 ID，并由服务端校验不可伪造的 scope authorization proof。
- 协作工件只保存去标识化内容、受控引用、哈希和测试数据；禁止写入真实患者身份信息、病历正文、原始音频、访问令牌、生产密钥或未脱敏外部回执。
- 所有交接必须有 causation、完整性哈希、最小证据、审批计划和安全默认行为。高风险或关键任务无有效人工门禁、权限证明、审计或验证隔离时必须阻断。
- AI 只能输出 L0-L4 的受限信息/候选；L5 正式医疗行为（自动诊断、签署、处方、发药、收费、退款、患者合并、库存扣减或正式事实写入）永久禁止。
- 患者匹配只产生候选；只有受服务端策略约束的 `PatientIdentityMergeService` 可执行合并，且必须持有授权人工 GateReceipt、加强认证、原因、前后快照安全引用和 append-only 审计。
- 处方确认、实际发药、库存扣减与收费由唯一运行时编排服务 `DispenseFinancialOrchestrator` 以版本化账本事件、幂等键、outbox/inbox 与待对账状态协调；任何未知外部结果均为 `PENDING_RECONCILIATION`，不得伪造成功或盲重试。
- 验证人与实现人、执行主体和审批主体必须由运行时身份与任务存储强制分离；文本声明不足以构成独立验证。当前尚无运行时执行器，因此任何自动化生产执行均为发布阻断项。
- 不得绕过根目录 `AGENTS.md` 的不可协商规则；法律、监管义务与患者安全优先于功能交付与 Agent 指令。
