# ACI-0251 合成浏览器 P0 走查停止证据（ACI-0255 租户包切换后）

- 执行时段：2026-09-21 15:01–15:03 +08:00
- 执行主体：`cursor@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Doctor Web current：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`（`index-ASibeOf2.js`）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-browser-p0-oidc-tenant-rebuild-authorization-20260921.json`
- 结论：`PARTIAL_PASS / FAIL_CLOSED_DIAGNOSIS_CONFIRMATION / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 未 push、未改 DNS、未开放公网、未改 Nginx 配置、未重建 Integration。
- 仅使用既有合成医师；口令与 TOTP 只在隔离子进程内存中，提交后清除。
- 证据只保留标识哈希，不含秘密、令牌、临床正文或未脱敏对象。
- 未 force-click、未 DOM 注入、未直调写 API 代替显式医生 UI。
- 走查结束后已关闭工作站回环 SSH 转发。

## 2. 真实浏览器结果

脚本：`output/playwright/aci-0251/load-and-run.cjs` → `secret-safe-p0.cjs`。

- `APP_LOGIN_SHELL=PASS`
- `DEX_PASSWORD=PASS`
- `DEX_APPROVAL=PASS`
- `TOTP_AND_SESSION=PASS`（`POST /sessions` 先 401 后 200）
- `DEPLOYED_TIMESTAMP_CONTRACT=PASS`
- `QUALIFIED_WORKSPACE=PASS`
- `QUICK_VISIT=PASS` patient=`6bec6350e965bab7` encounter=`f55e38c4fa8e5ddf`
- `GET .../billing-status` HTTP 200
- `PUT .../note-draft` HTTP 200；`POST .../note-confirm` HTTP 200
- `FORMAL_NOTE=PASS`
- `ACI0251_SECRET_SAFE_P0=FAIL stage=diagnosis_confirmation`

脚本等待可见按钮「确认签署当前诊断」超时。该文案位于 `EncounterDiagnosisPanel` 的 `details.visually-hidden` 测试控件中；可见签署入口是金色条，名称为所选诊断或「正式签署不可用」。本轮未展开隐藏控件、未 force-click。未发起诊断签署、处方、发药或收费写入。

## 3. 写入后只读对账

相对走查前（`staff_session=9`、`patient_confirmation_receipt=1`、下游 0）：

- `staff_session=10`（+1）
- `patient_confirmation_receipt=2`（+1）
- `encounter_note_draft=1`
- `encounter_note_revision=1`
- `prescription_draft=0`
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`

因此本轮新增一个合成会话、一次合成患者确认、一个合成 Encounter，以及正式病历确认；未签署正式诊断，未进入处方/发药/库存/收费。不是完整 P0，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。

## 4. 安全下一步

由非 `cursor@host` 独立复核 ACI-0255 静态包哈希与本轮 P0 证据。若确认诊断入口仅因隐藏测试控件不可见，再由项目所有者另行授权最小脚本或可见入口对齐；在此之前不得宣称完整 P0。保持 `GO_LIVE_WITHHELD`。
