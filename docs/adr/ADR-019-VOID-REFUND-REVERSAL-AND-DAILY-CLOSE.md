# ADR-019：作废、退款、冲正与日结聚合口径

- **状态：** `Accepted — ACI-0130 development/test scope only`
- **日期：** 2026-09-08
- **关联工作包：** OPS-01 ACI-0130
- **决策依据：** 项目所有者书面指令「领取并执行ACI-0130」，以及队列人类门禁「日结口径确认」。口径绑定交付计划 §7.4，不另发明锁账或自动调差。候选仍须非实施者独立复核。真实 ERPNext 合成联调环境仍 `NOT_PROVISIONED`，本切片不得声称 `INTEGRATION-VERIFIED`。

## 背景与问题

ACI-0129 已提供收费草稿、过账、全额/部分付款与欠款，但对作废、退款与日结返回 `BILLING_VOID_AND_CLOSE_NOT_IN_SCOPE`。若允许硬删收费或自动把日结差异改平，会破坏经营可追溯性，并与 `AGENTS.md` 的过账不可变、禁止硬删规则冲突。

## 决策

1. **日结是聚合视图，不是第二套账。** 契约版本 `aci0130-daily-close-v1`。按收费单 `businessDate` 汇总：已过账收费、实收（净已收）、欠款、退款、按支付方式汇总，以及差异。development/test 显示时区固定 `Asia/Shanghai`。
2. **差异只显示。** `varianceMinor = posted − received − outstanding`。`varianceAdjusted` 恒为 `false`。禁止自动调账、禁止把未知对账结果标为已平。不实现锁账盘点录入。
3. **作废保留原单。** 须原因。草稿，或净已收为零的过账单，可作废为 `VOIDED`。仍有净收款时 `409 BILLING_VOID_REQUIRES_FULL_REFUND`。禁止硬删。
4. **退款不超过净已收。** 仅 `POSTED` 可退款；原付款记录保留；追加退款记录。支付方式仍仅 `CASH` 与 `EXTERNAL_CONFIRMED`。不发起微信/支付宝资金交易。
5. **冲正是关联纠正。** `reasonCode=REVERSAL` 用于跨日或结账后更正，语义仍是退款或作废，不另建第二套金额事实。
6. **权限。** 医生与诊所管理员可作废与读取日结。医生、护士与管理员可退款。AI 拒绝。护士仍不能签方。
7. **审计 fail-closed。** `BILLING_CHARGE_VOID`、`BILLING_REFUND_RECORD`、`BILLING_DAILY_SUMMARY_READ` 审计失败返回 `503`，不返回成功结果。审计不记录金额原文。

## 备选方案与取舍

| 方案                | 结论 | 原因                         |
| ------------------- | ---- | ---------------------------- |
| 硬删除误开收费单    | 拒绝 | 破坏追溯                     |
| 有收款时直接作废    | 拒绝 | 静默丢掉已收资金             |
| 日结自动调平差异    | 拒绝 | 交付计划要求差异显示，不改账 |
| 本切片实现锁账盘点  | 拒绝 | 超出 ACI-0130 聚合范围       |
| 发起微信/支付宝退款 | 拒绝 | P0 只记录已确认结果          |

## 数据、权限、临床安全与运营影响

Patient/Encounter 仍以 Medplum 为临床源。价格、收费、付款、退款和日结仍以 ERPNext 为经营源。Integration 收费单是协调视图。作废/退款失败不得阻断病历或处方。护士可退款，不能作废或读取日结，仍不能签方。

## 迁移、回滚与验证证据

- 无新数据库表；development/test 使用内存 BillingProvider。
- 生产路径保持 `UnconfiguredBillingProvider` fail-closed。
- 验证：未付款作废、有收款须先退款、超退阻断、日结差异不调账、护士退款但拒绝作废/日结、AI 403、审计失败 503。不声明生产就绪或 INTEGRATION-VERIFIED。
