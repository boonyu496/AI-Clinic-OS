# ADR-015：发药核验状态机与 SOLO/护士二次核验

- **状态：** `Accepted — ACI-0126 development/test scope only`
- **日期：** 2026-09-07
- **关联工作包：** DISP-01 ACI-0126
- **决策依据：** 项目所有者批准 `aci0126-dispense-policy-v1`，并下达「领取 ACI-0126 开始执行」。候选仍须非实施者独立复核。本切片不授权真实 ERP 扣库或生产启用。

## 背景与问题

签方是 L5 正式医嘱。发药是另一次正式动作。SOLO 诊所需要医生在签方后自己完成发药，但不能把签方按钮当成发药。护士需要对已签署处方发药，但不能签方。单独管理员与 AI 不得发药。ACI-0125 只提供 FEFO 只读推荐；库存数量仍属于 ERPNext/Marley。

## 决策

1. **独立状态机：** 发药核验不是处方草稿状态。已签署处方可进入 `READY_TO_VERIFY`，成功后进入 `VERIFIED_AWAITING_STOCK_POSTING`。草稿、AI 候选、已拒绝签署一律 `NOT_READY`。
2. **二次核验：** 必须显式确认患者、药品、数量、批次、效期、实发基础数量，且 `secondVerificationAcknowledged: true`。签署、保存、安全检查或打印不能变成发药。
3. **权限：** `DISPENSE_VERIFY` 仅同范围 `DOCTOR` 或 `NURSE`。医生成功写入 `SELF_DISPENSE_VERIFIED`；护士写入 `NURSE_DISPENSE_VERIFIED`。单独 `CLINIC_ADMIN` 与无角色 AI 主体拒绝。护士签方仍走既有 `FORMAL_PRESCRIPTION_SIGN` 拒绝。
4. **FEFO：** 复用 ACI-0125 只读读模型。所选批次必须是当前完整 FEFO 单批次推荐；过期、隔离、召回、不足或单位换算未建立失败关闭。本切片不支持跨多批次凑齐。
5. **库存：** 本切片成功核验固定 `stockMutated: false`，不调用 ERP 写接口。库存过账状态在 ACI-0126 时为 `DEFERRED_TO_ACI0127`；ACI-0127 将其替换为 `NOT_POSTED` 及后续过账终态，见 [ADR-016](./ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md)。
6. **审计与幂等：** `DISPENSE_VERIFY` 走 append-only 临床审计；审计失败 503，不返回核验成功。同一 `Idempotency-Key` 重放返回同一记录。
7. **持久化：** development/test 使用租户隔离的工作层仓储（测试为内存实现）。未配置仓储时 503。这不是第二套库存账，也不是 `MedicationDispense` 事实源。
8. **不做：** ERP 扣库、部分发药、退药、撤销、标签打印、收费、生产启用、feature flag 关闭二次核验或审计。

## 备选方案与取舍

| 方案                     | 结论 | 原因                           |
| ------------------------ | ---- | ------------------------------ |
| 签方成功自动视为已发药   | 拒绝 | 违反签方/发药角色分离          |
| 管理员开关打开自助发药   | 拒绝 | 制度明确禁止普通管理员设置打开 |
| 本切片直接写 ERP 库存    | 拒绝 | 属于 ACI-0127                  |
| 未配置仓储时假装核验成功 | 拒绝 | 高风险正式动作必须失败关闭     |

## 数据、权限、临床安全与运营影响

核验记录以 `tenant_id`、`clinic_id`、`encounter_id` 隔离。Medplum 仍是正式处方事实源；ERPNext 仍是库存数量事实源。本切片只证明二次核验发生，不证明药品已从货架发出。医生工作台把「确认发药核验」做成与「签署正式处方」分离的按钮。

## 迁移、回滚与验证证据

- 无新数据库 migration；删除发药路由、权限项、工作层仓储和 UI 即可回滚候选。
- 验证：已签署通过、未签署/AI/拒绝拒绝、医生/护士审计码、管理员/AI 403、护士不能签方、过期批次阻断、审计失败 503、幂等重放、库存未变。
- 合成 FEFO fixture 不是真实发药或真实库存扣减。
