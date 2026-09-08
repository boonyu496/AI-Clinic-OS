# ADR-021：设备无关打印/扫码与期初应收导入

- **状态：** `Accepted — ACI-0132 development/test scope only`
- **日期：** 2026-09-08
- **关联工作包：** OPS-01 ACI-0132
- **决策依据：** 项目所有者书面指令「继续完成ACI-0132」。人类门禁「设备清单确认」绑定 `.agents/work-items/evidence/DLV00-DATA-DEVICE-INVENTORY.md`（2026-08-23 用户决策）：设备无关；处方/收据/标签走 OS/浏览器通用打印；扫码枪走 HID 键盘仿真。候选仍须非实施者独立复核。本切片不关闭 D-06B，不得声称打印机/扫码枪 E2E 或 `INTEGRATION-VERIFIED`。

## 背景与问题

小诊所需要在打印失败后重试、用扫码枪查找药品，并把旧系统欠款迁入经营视图。若把厂商 SDK 或具体型号写进领域代码，会抬高成本和锁定采购。若扫码自动发药/收费，会跳过规格批次核验。若把期初应收当成普通就诊收费并绕过 ERP Item Price，会破坏 ACI-0129 价目来源。

## 决策

1. **设备映射只登记逻辑角色到许可通道。** 契约版本 `aci0132-device-inventory-v1`。角色：`PRESCRIPTION_PRINTER`、`RECEIPT_PRINTER`、`LABEL_PRINTER`、`BARCODE_SCANNER`。许可通道仅 `BROWSER_OS_PRINT` 与 `HID_KEYBOARD_WEDGE`。`inventoryStrategy` 固定 `DEVICE_AGNOSTIC`，`d06bClosed` 固定 `false`。禁止厂商 SDK 与型号绑定。
2. **打印重试是操作日志。** 针对同一 `sourceId` 增加 `attemptNo`。`mutatesSource` 恒为 `false`。不得改写已签处方、库存过账或收费事实。实际 HTML 仍由既有打印端点生成。
3. **扫码只返回查找候选。** HID 键盘仿真解码后查目录。`autoDispense` 与 `autoCharge` 恒为 `false`。未识别可重试；多条命中须人工选择。不得跳过发药核验中的规格/批次检查。
4. **期初应收是历史欠款导入，不是第二套账。** 契约版本 `aci0132-opening-receivable-v1`。按 `sourceSystem` + `sourceId` 在租户/诊所内幂等导入 `POSTED` + `UNPAID`。`priceSource` 为 `OPENING_RECEIVABLE_IMPORT`。普通就诊收费仍必须来自 ERP Item Price，禁止调用方自报价。
5. **权限。** 医生、护士与管理员可读设备映射；仅管理员可写映射。医生与护士可打印重试和扫码。医生与管理员可导入期初应收。AI 拒绝。护士仍不能签方、作废或读日结。
6. **审计 fail-closed。** 设备映射读写、打印重试、扫码与期初应收导入审计失败返回 `503`。审计不记录金额、药品名或条码原文。
7. **未配置 fail-closed。** 生产路径保持 `UnconfiguredClinicOpsDeviceProvider` 与未配置收费来源。不编造打印成功、扫码命中或应收余额。

## 备选方案与取舍

| 方案                          | 结论 | 原因                               |
| ----------------------------- | ---- | ---------------------------------- |
| 绑定具体打印机/扫码枪型号     | 拒绝 | 违背设备无关门禁，抬高诊所成本     |
| 引入厂商打印/扫码 SDK         | 拒绝 | ADR-013/ADR-017 已拒绝；领域禁止   |
| 扫码自动发药或收费            | 拒绝 | 跳过规格/批次核验与人工确认        |
| 期初应收走普通 `createCharge` | 拒绝 | 会绕过 Item Price 或编造价目       |
| 本切片关闭 D-06B              | 拒绝 | 具体型号/驱动/纸张模板仍属接入登记 |

## 数据、权限、临床安全与运营影响

临床事实仍在 Medplum。经营事实仍在 ERPNext 协调视图。打印/扫码失败不得阻断直接接诊、手工病历、签方、收费或发药。患者标识在期初应收中只作可选引用，不创建 Patient。

## 迁移、回滚与验证证据

- 新增 `0018_create_ops_device_print_scan.sql`；回滚为删除三张 ops 表（仅共享环境接受前）。
- development/test 使用内存 adapter；生产路径保持未配置 fail-closed。
- 验证：拒绝厂商 SDK、打印重试不改变 sourceId、扫码不自动发药收费、期初应收幂等且普通收费仍要求 Item Price、医生/护士/管理员权限分立、AI 403、审计失败 503。不声明生产就绪、设备 E2E 或 INTEGRATION-VERIFIED。
