# ACI-0251 合成浏览器 P0 走查停止证据（可见金色诊断条选择器）

- 执行时段：2026-09-21 15:56–16:22 +08:00
- 执行主体：`cursor@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Doctor Web current：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`（`index-ASibeOf2.js`）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-visible-golden-dx-p0-rerun-authorization-20260921.json`
- 走查脚本：`output/playwright/aci-0251/secret-safe-p0.cjs` SHA-256 `834d1533a2a7c0eb76d6483b675a69e959fd08ccb6fb8bde4603eabdfccbe8a0`
- 结论：`PARTIAL_PASS / FAIL_CLOSED_PRESCRIPTION_CATALOG / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 未改产品源码、未 push、未改 DNS、未开放公网、未改 Nginx 配置、未重建 Integration。
- 仅调整 `output/playwright/aci-0251` 走查选择器；仅使用既有合成医师。
- 口令与 TOTP 只在隔离子进程内存中，提交后清除。
- 未 force-click `visually-hidden` 测试控件，未 DOM 注入，未直调写 API 代替显式医生 UI。
- 走查结束后已关闭工作站回环 SSH 转发。

## 2. 选择器调整

- 诊断：不再等待隐藏按钮「确认签署当前诊断」；改为可见 `button.v4-dx-golden-pill`，若文案为「正式签署不可用」或禁用则失败关闭。
- 诊断确认可见结果：等待 `.v4-dx-chips` 中的「已医生签署确认」，不再等待折叠流程详情里的「已记录本接诊确认诊断」。
- 处方：接诊页药品检索在 `visually-hidden` 引擎中；改为点击可见「前往手工开方（处方签署）」进入 L4「处方签署」页，再使用该页可见检索框。选项限定在 `#visit-drug-search`，避免点到隐藏 `<option>请选择</option>`。

## 3. 最后一次完整走查结果

脚本：`output/playwright/aci-0251/load-and-run.cjs` → `secret-safe-p0.cjs`。

- `APP_LOGIN_SHELL=PASS`
- `DEX_PASSWORD=PASS`
- `DEX_APPROVAL=PASS`
- `TOTP_AND_SESSION=PASS`
- `DEPLOYED_TIMESTAMP_CONTRACT=PASS`
- `QUALIFIED_WORKSPACE=PASS`
- `QUICK_VISIT=PASS` patient=`b46b2a595d2bc5ba` encounter=`9ee580fcd0a3f069`
- `FORMAL_NOTE=PASS`
- `POST .../conditions` HTTP 200
- `FORMAL_DIAGNOSIS=PASS`
- L4 页标题为「处方签署」；可见 combobox 已启用
- `GET /v1/drugs` HTTP 200
- `ACI0251_SECRET_SAFE_P0=FAIL stage=prescription_catalog_option`

`#visit-drug-search` 下无可见 `role=option`。未点击隐藏选项，未保存处方草稿，未签方、发药或收费。

## 4. 写入后只读对账

相对本授权开始前（`staff_session=10`、`patient_confirmation_receipt=2`、`encounter_note_draft=1`、`encounter_note_revision=1`、下游 0）。本轮含选择器迭代多次真实 Chrome 重跑：

- `staff_session=18`
- `patient_confirmation_receipt=10`
- `encounter_note_draft=9`
- `encounter_note_revision=9`
- `prescription_draft=0`
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`

Nginx 配置 SHA-256 仍为 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`。公网 80/443 HTTP 000 DROP。

## 5. 安全下一步

由非 `cursor@host` 独立复核本轮选择器与 P0 证据。完整 P0 仍被诊所药品目录可见建议项缺失阻断；若需改检索词或补目录，须项目所有者另行授权。保持 `GO_LIVE_WITHHELD`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
