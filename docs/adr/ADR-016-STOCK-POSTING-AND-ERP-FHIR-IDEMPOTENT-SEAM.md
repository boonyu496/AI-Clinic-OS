# ADR-016：发药库存扣减状态机与 ERP/FHIR 幂等过账

- **状态：** `Accepted — ACI-0127 development/test scope only`
- **日期：** 2026-09-08
- **关联工作包：** DISP-01 ACI-0127
- **决策依据：** 项目所有者下达「领取并执行任务ACI-0127」。队列人类门禁为「无」。候选仍须非实施者独立复核。本切片不授权真实 ERP 生产连接或生产启用。

## 背景与问题

ACI-0126 只证明二次核验发生，并把库存过账标为延期。交付计划要求用同一 `idempotency_key` 协调 ERPNext 库存事务与 Medplum `MedicationDispense`；超时后查询结果，不得盲目重复扣减。部分发药、退药、撤销未发剩余和失败补偿需要显式状态。

## 决策

1. **独立过账状态机：** 核验成功后为 `NOT_POSTED`。过账记录进入 `POSTING`，终态为 `POSTED`、`PARTIALLY_DISPENSED`、`RETURNED`、`CANCELLED`、`FAILED`、`COMPENSATED` 或 `PENDING_RECONCILIATION`。
2. **单一 seam：** `POST /v1/encounters/:encounterId/stock-postings` 以 `operation=DEDUCT|RETURN|CANCEL_REMAINDER` 表达全部写侧。`DEDUCT` 可 `FULL` 或 `PARTIAL`。
3. **Outbox 协调：** 先持久化过账记录，再调用 ERP 写接口。ERP 返回未知时按同一幂等键查询；查到已过账则继续 FHIR，查不到或仍未知则 `PENDING_RECONCILIATION`，不得二次扣减。
4. **双写确认：** ERP 成功且 FHIR `MedicationDispense` 成功才把扣减/退药标为完成。FHIR 失败则对 ERP 做反向补偿；补偿未知同样进入待对账。
5. **数量账：** 已核验数量减去净扣减得到剩余。部分发药后可继续扣减、退药或撤销未发剩余。退药必须关联一次成功扣减，并通过 ERP 反向事务，不直接改余额。
6. **安全默认：** 未核验/未签署/AI/单独管理员拒绝。过期、隔离、召回、不足与负库存失败关闭。审计失败 503。
7. **事实源：** ERPNext 仍是库存数量事实源；本仓储是 Integration 协调层，不是第二套库存账。MedicationDispense 只在 ERP 成功后记录临床引用。
8. **不做：** 真实 ERP/Medplum 生产连接、标签打印、收费、换批次、盘点调整、默认负库存。

## 备选方案与取舍

| 方案                             | 结论 | 原因                               |
| -------------------------------- | ---- | ---------------------------------- |
| 核验成功自动扣库                 | 拒绝 | 核验与库存过账必须可分开失败和对账 |
| 超时后立即重试 ERP 写            | 拒绝 | 可能造成重复扣减                   |
| FHIR 失败仍保留 ERP 扣减成功     | 拒绝 | 临床发药与库存结果必须可对账       |
| 未配置 MedicationDispense 仍扣库 | 拒绝 | 双写缺一侧时必须补偿或待对账       |

## 数据、权限、临床安全与运营影响

过账权限复用 `DISPENSE_VERIFY`（同范围医生或护士）。审计码为 `DISPENSE_STOCK_POST`、`DISPENSE_STOCK_RETURN`、`DISPENSE_STOCK_CANCEL`。未知结果写 `OUTCOME_UNKNOWN`。医生工作台把「确认库存扣减」做成与签方、核验分离的按钮。合成 writer/仓储不是真实 ERP 集成验证。

## 迁移、回滚与验证证据

- 无新数据库 migration；development/test 使用内存 outbox 与内存 ERP writer。删除过账路由、writer 与 UI 即可回滚候选。
- 验证：全额扣减、部分发药、退药、撤销剩余、幂等重放、超时查询、未知待对账、负库存、未核验/管理员/AI 拒绝、FHIR 失败补偿、审计失败。
