# ACI-0184 实施者自验证

- 执行者：`cursor@host`
- 堆叠起点：ACI-0183 同树 `cursor/aci-0183-today-board-follow-up`，基线 `818142dc5f616bc653777894541304a8a5605bc7`
- 隔离工作树：`C:/Temp/aci0183-ops01-closeout`
- 实施提交：无（工作树未提交；所有者未授权 commit）
- 结论：`TESTED / AWAITING_VALIDATION`

## 实际执行

- Integration：`inventory-reminders` 领域/路由/审计仓储、`authorization`、`config`、`audit-coverage-catalog`、`migration-numbering` 共 39 tests PASS（7 files）。
- Doctor Web `App.test.tsx`：31 tests PASS（未配置文案、近效期标识、信息性声明；数量不出现在成功路径断言中）。
- Integration / Doctor Web `tsc --noEmit`：PASS。
- 定向 Prettier 与 `git diff --check`：PASS。
- 治理：`check-work-items.mjs` 与 `check-handoffs.mjs` 在本切片转 `AWAITING_VALIDATION` 后重跑。

## 已证明边界

- `GET /v1/ops/inventory-reminders` 返回近效期、过期在库与隔离标识；契约 `aci0184-inventory-reminders-v1`；`informationalOnly: true`；`sourceOfTruth: ERPNEXT_MARLEY`。
- DTO 不含数量。空药品清单返回 `catalogStatus=UNCONFIGURED_ITEM_LIST`，不是全仓转储。
- Reader 未装配 `503 INVENTORY_REMINDERS_UNCONFIGURED`；审计失败 `503 INVENTORY_REMINDERS_AUDIT_FAILED` 且不返回提醒。
- 新动作 `INVENTORY_REMINDER_READ`：`DOCTOR | NURSE | CLINIC_ADMIN`；未扩大医生专用 `INVENTORY_STATUS_READ`。AI 拒绝。
- 医生/护士/诊所管理员主页展示信息性面板；失败不阻断 Quick Visit。

## 未验证与禁止提升

- 未对真实 ERPNext 读取；未应用迁移 `0029` 到共享库；未跑浏览器 E2E、全量 `pnpm verify`。
- 未独立复核、所有者验收、merge、push origin 或 deploy。
- 不构成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
