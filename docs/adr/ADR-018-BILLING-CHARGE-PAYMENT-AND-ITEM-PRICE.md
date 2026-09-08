# ADR-018：收费单据、Item Price 价目快照与付款/欠款

- **状态：** `Accepted — ACI-0129 development/test scope only`
- **日期：** 2026-09-08
- **关联工作包：** OPS-01 ACI-0129
- **决策依据：** 项目所有者书面指令「上岗领取执行ACI-0129」，以及队列人类门禁「价目来源确认」。候选仍须非实施者独立复核。真实 ERPNext 合成联调环境仍 `NOT_PROVISIONED`，本切片不得声称 `INTEGRATION-VERIFIED`。

## 背景与问题

交付计划要求收费支持诊疗项目明细、全额/部分付款和欠款，金额使用 Decimal/最小货币单位。WP-MVP-02A 只留下 Provider 无关壳与 `UnconfiguredBillingProvider`。若允许调用方自报价或在 Integration 维护第二套价目，会与 ERPNext 经营事实冲突，并引入二进制浮点或随意舍入风险。

## 决策

1. **价目来源：** 唯一权威来源是 ERPNext/Marley Item Price。收费行在创建时快照 `unitAmountMinor`、币种、`erpItemCode` 与 `priceListVersion`。契约版本 `aci0129-erpnext-item-price-v1`。
2. **禁止自报价：** 创建请求只含 `serviceItemId` 与十进制数量字符串。出现单价字段直接校验失败。禁止本地价目表。
3. **金额语义：** 单价与合计使用整数最小货币单位；数量使用十进制字符串。`quantity × unitPrice` 必须精确落到整数最小单位，禁止自动舍入和二进制浮点。
4. **状态机：** `DRAFT` 创建后须显式过账为 `POSTED`。仅 `POSTED` 可登记付款。结算为 `UNPAID` / `PARTIALLY_PAID` / `PAID`。欠款 = 应收 − 已收。禁止超收。
5. **支付方式：** P0 只登记 `CASH` 或 `EXTERNAL_CONFIRMED`（须渠道与回执标识）。不发起微信/支付宝资金交易。
6. **范围边界：** 作废、退款、冲正与日结留给 ACI-0130；本切片对这些操作返回 `BILLING_VOID_AND_CLOSE_NOT_IN_SCOPE`。
7. **权限与审计：** 医生、护士与诊所管理员可创建/过账/收款。AI 拒绝。过账与付款审计失败 503 fail-closed。审计不记录金额原文。
8. **事实源：** Integration 收费单是协调视图，不是第二套账。合成价目仅用于 development/test。

## 备选方案与取舍

| 方案                     | 结论 | 原因                    |
| ------------------------ | ---- | ----------------------- |
| 医生手填单价             | 拒绝 | 绕过 ERP 价目，无法对账 |
| 本地价目表               | 拒绝 | 第二套经营事实          |
| 对草稿直接收款           | 拒绝 | 未过账应收不是正式收费  |
| 自动四舍五入到分         | 拒绝 | 静默改金额              |
| 在本切片实现退款/日结    | 拒绝 | 属于 ACI-0130           |
| 把内存价目标为集成已验证 | 拒绝 | 环境仍 NOT_PROVISIONED  |

## 数据、权限、临床安全与运营影响

Patient/Encounter 仍以 Medplum 为临床源。价格、收费和付款仍以 ERPNext 为经营源。收费失败不得阻断病历或处方。库存可见性不得影响价目。护士可收款，仍不能签方。

## 迁移、回滚与验证证据

- 无新数据库表；development/test 使用内存 BillingProvider 与合成 Item Price。
- 生产路径保持 `UnconfiguredBillingProvider` fail-closed。
- 验证：缺价/非精确金额/草稿收款/超收/AI 拒绝/审计失败 503/作废不在范围。不声明生产就绪或 INTEGRATION-VERIFIED。
