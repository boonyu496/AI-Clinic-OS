# P0 ERPNext / Marley 数据模型

状态：`DRAFT v0.1`。DocType 名称和自定义字段必须在选定 ERPNext/Marley 版本上验证后创建 migration/fixture。

## 主数据与单据

| 业务      | ERPNext/Marley 候选对象          | 规则                                       |
| --------- | -------------------------------- | ------------------------------------------ |
| 药品/耗材 | Item + Healthcare 扩展           | 有业务历史后只能停用                       |
| 库位      | 叶级 Warehouse                   | 余额唯一事实来源；UI 显示友好柜/层/位编码  |
| 批号/效期 | Batch                            | FEFO 推荐；过期批次禁止正常发药            |
| 库存变化  | Stock Entry / Stock Ledger Entry | 禁止直接修改余额                           |
| 供应商    | Supplier                         | 资质与附件按机构政策保存                   |
| 采购      | Purchase Order/Receipt/Invoice   | 到货逐批记录批号、效期、数量、价格和供货方 |
| 收费      | Item + Sales Invoice             | Doctor Web 提供简洁视图，不暴露会计后台    |
| 收款/退款 | Payment Entry / Credit 流程      | 支持部分支付、待收和冲销                   |
| 支出      | 独立业务视图映射财务单据         | 草稿可改；过账后只能冲销/更正              |

## 库存不变量

- 基础库存单位统一保存，数量使用 Decimal，禁止浮点换算；
- `Available = On Hand` 是 SOLO 默认；Reservation 后续按并发需要启用；
- 同药不同批次、不同库位分别记账；
- 正式发药时才扣库存，医生确认处方只产生待调剂需求；
- 负库存默认拦截；
- 每次变更保存单据、原因、操作人、变更前后数量与 correlation ID。

## ACI-0125 批次读模型与单位换算

- `ERPNext/Marley` 提供 tenant/clinic/Item 范围内的批次、效期、库位、质量状态、基础库存单位和可用数量快照；Integration 不复制或维护权威库存余额。
- 盒、板、片只作为 Item 级单位标签。每个 `erpItemCode` 分别维护版本化的 `PURCHASE` / `DISPENSE` 来源单位到 `baseStockUnit` 的直接 Decimal 比例；没有全局「标准盒」或「标准板」比例，也不做跨 Item 或链式推断。
- 映射缺失、重复冲突、未生效、已过期或 Item 不匹配时返回 `UNIT_CONVERSION_NOT_ESTABLISHED`，不自动舍入且不生成批次分配。
- FEFO 读预览按诊所本地日期排除已过期、隔离、召回、零可用量和基础单位不一致的批次，再按效期、库位、批号、批次 ID 稳定排序。该预览不执行库存预留或扣减。
- 当前真实生产换算行仍未配置；合成 fixture 不得写入生产。ACI-0166 装配了 REST transport，但仍不是 `INTEGRATION-VERIFIED`。详细决定见 [ADR-014](./adr/ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md)。
- ACI-0166 在诊所 ERP HTTP 组成齐全时用 REST 读取 `Item` / `Batch` / `get_batch_qty`，只投影映射库位内的批次。`stock_uom` 作为基础库存单位；`UOM Conversion Detail` 只提供该 Item 的直接 `factorToBase`，不链式推导、不按名称猜测盒/板/片。`Batch.disabled` 映射为 `QUARANTINED`；没有批准字段时不发明 `RECALLED`。数量只接受可精确表示的十进制字符串。Integration 不保存第二套库存余额。
- ACI-0262 将 `validUntil` 保留为读快照 TTL 和追溯字段，但不把其每次读取的时钟漂移当成 FEFO 分配身份变化。发药 POST 仍须实时重读 ERP；来源版本、营业日、批次、库位、效期、分配数量、基础单位或换算表版本变化时继续失败关闭。

## ACI-0166 发药核验仓储

- Integration 把已核验发药记录保存在 tenant/clinic 范围的 Postgres `dispense_verification` 表中，作为发药工作流视图，不是库存或临床事实源。
- 同一就诊在同一诊所只能有一条核验；幂等键在 tenant/clinic 内唯一。库存扣减仍走 ERP Stock Entry。
- 禁止用内存仓储作为生产 HTTP 发药路径。

## ACI-0129 价目快照与收费

- 收费行单价只允许来自 ERPNext/Marley Item Price 快照；Integration 不得维护第二套价目，调用方不得自报单价。
- 金额使用整数最小货币单位，数量使用十进制字符串；无法精确表示时 `PRICE_SOURCE_NOT_ESTABLISHED` 或 `BILLING_LINE_AMOUNT_NOT_EXACT`，禁止自动舍入。
- 合成价目行仅用于 development/test，不得伪称为诊所真实收费标准。详见 [ADR-018](./adr/ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md)。

## ACI-0146 库存过账映射

- Integration 将已核验发药的 `DEDUCT` 映射为 ERPNext `Stock Entry / Material Issue`，将补偿或退回的 `RETURN` 映射为 `Stock Entry / Material Receipt`；只有 ERP 单据 `docstatus=1` 才可报告 `POSTED`。
- `custom_ai_clinic_operation_hash` 是 tenant、clinic、source event 与 idempotency key 的 SHA-256；本机 fixture 将该字段设置为唯一索引。相同 identity 但 payload hash、方向或范围不一致时失败关闭，不得生成第二次库存变更。
- 同步字段还包括 payload hash、tenant、clinic、mapping version 和 correlation ID。它们用于防重与对账，不复制患者病历或处方正文；库存余额仍只由 ERPNext Stock Ledger 产生。
- 本机 fixture 只验证锁定版本与合成公司、库位、物料、批次。真实诊所仍需受控 migration、clinic/company/warehouse 映射、最小权限凭据、备份恢复和独立验收，不得直接复用实验室 fixture。

## ACI-0147 收费与收款过账映射

- Integration 将已快照的门诊收费行映射为 ERPNext `Sales Invoice`，将现金收款映射为已分配到该发票的 `Payment Entry`；只有 ERP 单据 `docstatus=1` 才可报告 `POSTED`。
- `custom_ai_clinic_operation_hash` 在 Sales Invoice 与 Payment Entry 上分别唯一，散列包含 document kind、tenant、clinic、source event 与 idempotency key。相同 identity 但 payload hash、客户或金额不一致时失败关闭，不得生成第二张财务单据。
- 金额只使用整数最小货币单位与两位小数的十进制字符串；无法精确解析 ERP 金额时失败关闭，禁止二进制浮点运算或自动舍入。
- 付款不得超过当前发票 `outstanding_amount`。超时或无法确认 submit 时返回 `UNKNOWN`，后续只读查询对账，不得盲写第二次收款。
- 本机 fixture 只验证锁定版本与合成 Customer、非库存服务 Item、Item Price 和现金收款账户。不写入患者病历。ACI-0164 装配 REST writer，ACI-0165 装配 HTTP Billing Provider 与 durable 仓储；是否具备云端真实连通性必须另行验证。

## ACI-0148 退款与作废过账映射

- Integration 将现金退款映射为已分配到原 `Sales Invoice` 的 `Payment Entry`（`payment_type=Pay`，现金账户出、应收账户入）；只有 ERP 单据 `docstatus=1` 才可报告退款 `POSTED`。
- 退款操作散列使用 `PAYMENT_REFUND` document kind，与收款 `PAYMENT_ENTRY` 区分；仍写入同一 Payment Entry 唯一字段 `custom_ai_clinic_operation_hash`。mapping version 保持 `aci0147-billing-posting-v1`。
- 退款不得超过当前发票净已收（`grand_total - outstanding_amount`）。超时或无法确认 submit 时返回 `UNKNOWN`，后续只读 `queryRefund` 对账，不得盲写第二次退款。
- 作废针对原发票 identity 调用 Sales Invoice `cancel`，不另写第二套操作散列。仅当净已收为零时允许 cancel；仍有净收款时 `VOID_REQUIRES_FULL_REFUND`。已 cancel（`docstatus=2`）的重放保持幂等，且只有确认 `docstatus=2` 后才报告作废 `POSTED`。
- 本切片不实现日结自动调账，也不把 Credit Note 作为主退款路径。ACI-0164 装配 REST writer，ACI-0165 装配 HTTP Billing Provider；均不等于云端 ERPNext 验收。

## ACI-0149 日结只读聚合

- Integration 按营业日、tenant 与 clinic 只读聚合 ERPNext `Sales Invoice` 与已提交 `Payment Entry`；`queryDailyClose` 只使用 GET，不得 POST、submit、cancel 或写入 GL/锁账。
- 已过账收费来自 `docstatus=1` 的发票 `grand_total`；实收为净已收（`grand_total - outstanding_amount`）；欠款为 `outstanding_amount`；退款为分配到当日发票的 `payment_type=Pay` 单据。
- 按支付方式汇总现金收款与退款；本机实验室无外部已确认通道，`EXTERNAL_CONFIRMED` 保持为 0。
- `varianceAdjusted` 恒为 false。差异只显示，禁止自动调账、锁账或盘点录入。超时或金额无法精确解析时返回 `UNKNOWN`，不得伪造已平日结。
- mapping version 保持 `aci0147-billing-posting-v1`；日结契约版本保持 `aci0130-daily-close-v1`。ACI-0164/0165 已组成 REST writer 与 HTTP Billing Provider；真实部署仍需凭据、权限与对账证据。

## ACI-0180 ERP REST 最小权限凭据分离

- 库存批次读取与库存事务写入使用独立 `ERPNEXT_INVENTORY_API_KEY/ERPNEXT_INVENTORY_API_SECRET`，对应仅具 `Stock User` 的合成 API identity。
- Item Price、Sales Invoice、Payment Entry、退款与日结读取使用独立 `ERPNEXT_BILLING_API_KEY/ERPNEXT_BILLING_API_SECRET`，对应仅具 `Sales User` + `Accounts User` 的合成 API identity。
- legacy `ERPNEXT_API_KEY/ERPNEXT_API_SECRET` 只保留兼容；共享模式与分离模式同时出现时配置必须失败，防止误用宽权限身份。所有 secret 只在未跟踪的操作者 secret store。

## ACI-0130 作废、退款与日结

- 收费、付款、退款和日结仍以 ERPNext/Marley 为经营事实源；Integration 收费单是协调视图，禁止硬删。
- 作废须原因；草稿或净已收为零的过账单可作废。仍有净收款时必须先退款。退款不得超过净已收，原付款记录保留。
- 日结按营业日聚合已过账收费、实收、欠款、退款、按支付方式汇总和差异；差异只显示，禁止自动调账。详见 [ADR-019](./adr/ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md)。

## Patient 镜像

ERP 侧仅保存完成结算所需的最小 Customer/Patient 镜像和 Medplum Patient ID。临床病史、过敏、主诉和诊断正文不复制到 ERP。

## 药品采购收货返修候选（2026-10-07）

ERP 原生 Item、Batch、Purchase Receipt、Stock Ledger Entry 是建档/进货事实源；本地目录及收货状态是协调视图。Purchase Receipt 操作唯一哈希和载荷哈希由服务器生成，提交后按公司/仓库/商品/数量/批次读回库存账；无证据不返回正式成功。收货金额先记录，发票到后才由既有 ERP 发票流程确认应付。未创建采购发票或付款。零价需明确核对，采购单位只使用商品已有显式因子；不从包装规格猜换算。货位仍为带审计的可选诊所摆放备注，不是 ERP Warehouse，也不按药名生成临床映射。详见 [实施报告](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)，保持独立复核与发布门禁。

### 2026-10-07 原收货草稿修订增量

原生 Purchase Receipt 仅在 docstatus=0、原操作/公司/诊所/旧载荷核对一致时支持 PUT 原单。原 custom_ai_clinic_payload_hash、operation/source/correlation 保持不变；新增 custom_ai_clinic_revision_hash 记录当前修订载荷，仅未提交时可改，提交后不可改。0073 保存旧 ERP 输入快照，已有行 NULL，无历史库存或金额变动。修改后必须重新展示实际金额并由用户确认。已提交单据走原有授权退货/冲销，不支持此修订。收货记录采购金额，不要求发票；本轮不新增采购发票、应付、付款流程。

## ACI-0394 单位表内容身份后继（DRAFT）

新Integration ERP reader以tenant/clinic、Item、stock_uom、有效期和规范化role/sourceUnit/factor生成erp-item-uom-v2-<SHA256-base64url>，完整digest/59字符，旧mapping字段上限64保持。等价decimal字符串、ERP行顺序与同值重复不导致漂移；冲突因子/非1基础单位行拒绝。原v1历史标识/旧已保存mapping不改，新内容版本不等于许可、临床profile确认、数据迁移或密码签名。

中央Decimal模型和ERP经营事实归属保持。3旧库存循环分数尚未获批，不能从规格补ERP单位行或舍入过账；需要独立受控库存基准迁移/精确合同、原台账保全、审计/对账/回滚和授权。本软件候选未改真实stock_uom、uoms、余额或stock ledger，0迁移。见ACI-0394-ERP-UNIT-VERSION-AND-MAPPING-GUARD.md与exact候选。
