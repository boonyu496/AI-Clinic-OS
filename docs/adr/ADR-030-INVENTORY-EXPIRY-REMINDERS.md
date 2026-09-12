# ADR-030：库存效期提醒（只读经营信息）

- **状态：** `Accepted — ACI-0184 candidate; independent review still required`
- **日期：** 2026-09-12
- **关联工作包：** OPS-01 ACI-0184
- **决策依据：** 项目所有者书面指令继续 OPS-01 下一阶段。候选仍须非实施者独立复核。本切片不得声称 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 背景与问题

交付计划 OPS-01 列出库存提醒。ACI-0131 今日任务板行需要 Encounter/Patient，不能承载仓库批次。FEFO 已阻断过期发药，但医生/护士/管理员仍需要看到近效期、过期在库与隔离批次，且不得把库存信息写进 Safety Engine 或处方建议。

本地药品目录没有 `erpItemCode`，本切片不得发明全仓库 ERP 转储。

## 决策

1. **独立只读 API。** `GET /v1/ops/inventory-reminders`。不并入今日任务板投影行。
2. **ERPNext 仍是唯一库存事实源。** DTO 不含数量、库位自由文本或第二套余额。只含 item/batch/expiry 标识与提醒种类。
3. **种类。** `NEAR_EXPIRY`（诊所日 `Asia/Shanghai` 起 30 个日历日，含当日，运营默认而非临床政策）、`EXPIRED_AVAILABLE`（`AVAILABLE` 且效期早于当日）、`QUARANTINED`。召回批次不进入本提醒。零可用数量不提醒。
4. **药品清单。** 环境变量 `INVENTORY_REMINDER_ERP_ITEM_CODES`（逗号分隔，最多 32）。ERP Reader 已装配但清单为空时返回 `catalogStatus: UNCONFIGURED_ITEM_LIST` 与空列表，不 503。Reader 未装配时 `503 INVENTORY_REMINDERS_UNCONFIGURED`。单项 ERP 读取失败跳过该编码，不拖垮整表。
5. **权限。** 新动作 `INVENTORY_REMINDER_READ`，角色 `DOCTOR | NURSE | CLINIC_ADMIN`。不扩大医生专用的 `INVENTORY_STATUS_READ`。
6. **审计 fail-closed。** 迁移 `0029` `ops_inventory_reminder_audit_event`。审计失败 `503`，不返回提醒。审计不含数量或药品名。
7. **UI 信息性。** 医生首页、护士首页与诊所管理页展示。文案固定声明不是发药、处方或安全检查。失败不得阻断接诊。

## 备选方案与取舍

| 方案                       | 结论 | 原因                                        |
| -------------------------- | ---- | ------------------------------------------- |
| 塞进今日任务板投影行       | 拒绝 | 需要 Encounter/Patient，会变成第二库存      |
| 全仓库 ERP 转储            | 拒绝 | 本地目录无 erpItemCode，超出 P0             |
| 扩大 INVENTORY_STATUS_READ | 拒绝 | 该动作仅医生，护士/管理员读提醒需要独立授权 |
| 低库存/再订货点            | 拒绝 | 无授权阈值，不得发明经营政策                |

## 数据、权限、临床安全与运营影响

库存数量与批次仍以 ERPNext 为准。本 API 不得影响 Safety Engine、签方或发药核验。提醒失败不得阻断 Quick Visit。30 日窗口只是运营默认，变更需另开 ADR。

## 迁移、回滚与验证证据

- 新增 `0029_create_ops_inventory_reminder_audit.sql`；回滚为 `DROP TABLE ops_inventory_reminder_audit_event`（仅共享环境接受前）。
- 验证：三类提醒、零数量排除、跨诊所快照丢弃、空清单不 503、单项读取失败跳过、医生/护士/管理员可读、AI 403、审计失败 503、响应无数量。不声明生产就绪或 INTEGRATION-VERIFIED。
