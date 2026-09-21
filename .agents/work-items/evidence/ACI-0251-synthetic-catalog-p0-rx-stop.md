# ACI-0251 合成药品目录补充与 P0 处方续跑停止证据

- 执行时段：2026-09-21 16:32–16:55 +08:00
- 执行主体：`cursor@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Doctor Web current：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`（`index-ASibeOf2.js`）
- Integration 镜像 ID：`sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`（未重建）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-synthetic-catalog-p0-rx-continuation-authorization-20260921.json`
- 走查脚本：`output/playwright/aci-0251/secret-safe-p0.cjs`
- 结论：`PARTIAL_PASS / FAIL_CLOSED_CLINIC_ERP_MAPPING_SCOPE_MISMATCH / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 未改产品源码、未 push、未改 DNS、未开放公网、未改 Nginx 配置、未重建 Integration 镜像、未 recreate 容器。
- 未 force-click 隐藏控件，未 DOM 注入，未直调写 API 代替显式医生 UI。
- 未按中文名猜测新 ERP SKU；复用现网已有 `SYN-PARACETAMOL`。
- 口令与 TOTP 只在隔离子进程内存中。
- 走查结束后关闭工作站回环 SSH 转发。

## 2. 合成目录与映射

现网探测：`drug_catalog_item` 与 `clinical_drug_erp_item_mapping` 均为 0。ERP Item `SYN-PARACETAMOL` 存在（未禁用、批次管理、`stock_uom=Nos`、`Stores - CLN` 有结存）。`ACI0146-SYNTH-DRUG` / `ACI0147-SYNTH-CONSULT` 为 404，未新建第二 SKU。

已写入仅限 `CLN-PROD-001` / `CLN-MAIN-001`：

- LOCAL_MVP 目录一项，`clinical_code=PARACETAMOL`，检索词覆盖 P0「对乙酰氨基酚」
- 剂量规格 500 mg / tablet
- 所有者确认的唯一映射 → 现网 `SYN-PARACETAMOL`（`erp-item-uom-v1`），含 ATTEMPTED/SUCCEEDED 审计
- ERP 侧为同一 SKU 补 `tablet` 换算因子 1，并为库存/收费 API 角色补 Batch 与 Item Price 只读（未新建商品）

探测后：`catalog_scope=1`，`mapping_active=1`。Item Price 列表对收费键从 403 变为 200。

## 3. 真实 Chrome P0

脚本：`output/playwright/aci-0251/load-and-run.cjs` → `secret-safe-p0.cjs`。

- 登录壳 / Dex / TOTP / 会话 / Quick Visit / 正式病历 / 正式诊断：PASS
- 可见 L4 目录建议项：PASS（`GET /v1/drugs` 200）
- `保存并检查` 后 `POST .../prescription-draft/evaluate` 200
- `POST .../prescription-sign` 200，`PRESCRIPTION_SIGNED=PASS`
- 可见导航「收费发药」进入发药核验；`GET .../erp-item-mapping` 200
- `确认发药核验` 因无可用 FEFO 推荐批次保持禁用，失败关闭
- `GET /v1/billing/service-items` **403** `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`
- 未发药、未扣库、未创建收费单

## 4. 对账

相对本授权开始前（`staff_session=18`、`prescription_draft=0`、下游 0）：

- `staff_session=23`
- `patient_confirmation_receipt=15`
- `encounter_note_draft=14` / `encounter_note_revision=14`
- `prescription_draft=4`（其中 `SIGNED=3`）
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`

容器内 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID` 仍为 36 位 UUID，不等于 `CLN-PROD-001` / `CLN-MAIN-001`。Nginx 配置 SHA-256 仍为 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`。公网 80/443 HTTP 000 DROP。

## 5. 安全下一步

由非 `cursor@host` 独立复核本轮目录种子、映射审计与签方证据。发药/收费被诊所-ERP 站点作用域不一致失败关闭；若要对齐 `CLINIC_ERP_TENANT_ID=CLN-PROD-001` 与 `CLINIC_ERP_CLINIC_ID=CLN-MAIN-001`（同一镜像、不重建），须项目所有者另行授权。保持 `GO_LIVE_WITHHELD`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
