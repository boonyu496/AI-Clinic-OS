# ACI-0251 VR-025105 返修：run-bound 脱敏收据

- 执行时段：2026-09-21 18:53–19:10 +08:00
- 执行主体：`cursor@host`
- 产品代码基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- 父提交（治理 candidate 的 parent）：`c41db1856fe2861d4ad1807224ca468f5e659508`
- Doctor Web current：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`（`index-ASibeOf2.js`）
- Integration 镜像：`sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`（未重建）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-vr025105-rework-authorization-20260921.json`
- 原停止证据：`.agents/work-items/evidence/ACI-0251-synthetic-catalog-p0-rx-stop.md`
- 走查脚本：`output/playwright/aci-0251/secret-safe-p0.cjs`（新增 GET-only `ACI251_RECEIPT_ONLY`）
- 结论：`REWORK_RECEIPTS_CAPTURED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 未改产品源码、未 push、未改 DNS、未开放公网、未改 Nginx、未重建 Integration、未对齐 `CLINIC_ERP_*`。
- 未 POST 发药核验、库存过账、收费单或完成接诊。
- 只读 Postgres 对账只输出标识哈希；GET-only Chrome 只读取 `dispense-verification` 与 `billing/service-items`。
- AP-025101 仅覆盖上一阶段「目录为空失败关闭」，不是本轮目录/签方/返修的最终验收。

## 2. 运行窗（绑定原授权执行）

- `WINDOW_START=2026-09-21 16:32:00+08`
- `WINDOW_END=2026-09-21 16:56:00+08`
- `TENANT=CLN-PROD-001`
- `CLINIC=CLN-MAIN-001`
- `RUN_MARKER=aci0251-catalog-seed-20260921`（映射审计 `correlation_id`）

窗内只读重算：

- `catalog_window=1`（`catalog_scope=1`）
- `mapping_active=1`
- `mapping_audit_window=2`
- `prescription_signed_window=3`（全表 SIGNED=3，故这 3 条均落在本窗）
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`
- `staff_session_window=5`；GET-only 返修登录后会话总数增加 1，不在上述窗内

## 3. 目录 / 唯一映射 / 审计

`CATALOG_ROW` `id=365249abb169e5e9` `status=ACTIVE` `clinical_code=PARACETAMOL` `name_len=7` `base_stock_unit=Nos`

`MAPPING_ROW` `id=0d7ffde4dbe3702b` `catalog_id=365249abb169e5e9` `erp_item_code=SYN-PARACETAMOL` `status=ACTIVE` `mapping_version=1` `dispensing_unit=tablet` `unit_conversion_version=erp-item-uom-v1` `confirmed_by=project_owner@ai-clinic-os`

`MAPPING_AUDIT`

- `id=1e55b214028d59a3` `event_type=CLINICAL_DRUG_ERP_MAPPING_WRITE:ATTEMPTED` `actor_id=project_owner@ai-clinic-os` `actor_role=PROJECT_OWNER` `correlation_id=aci0251-catalog-seed-20260921` `failure_code=none`
- `id=c22a1cf9231ed4c9` `event_type=CLINICAL_DRUG_ERP_MAPPING_WRITE:SUCCEEDED` `mapping_id=0d7ffde4dbe3702b` `erp_item_code=SYN-PARACETAMOL` `mapping_version=1` `failure_code=none`

## 4. 正式签方（窗内 3 条）

| draft_id 哈希      | encounter 哈希     | patient 哈希       | status | content_hash                                                       | last_correlation_id                    |
| ------------------ | ------------------ | ------------------ | ------ | ------------------------------------------------------------------ | -------------------------------------- |
| `2d7f27206d00a156` | `6a2b9b5560280ae4` | `fa24cdd466a63fb2` | SIGNED | `0f8ac4c617aff0bd69b6c5d08bd22e19cb5f3457b38dd0d762326ed8edaaffca` | `0f6d630c-6840-4915-a66b-8f052f82378f` |
| `0b1f10bd820216f8` | `cf12dc21698d0a60` | `6c99964d0b15ab03` | SIGNED | `ebbb791a9b96f33afb95d21a79db1980b1457f43347e7184c75f9d1bf1ebbf65` | `08ea54d3-7ebc-4ee3-9270-135f59897c6c` |
| `1da3a6a951c5e8c4` | `91eb492fab6e5a2d` | `767cdf222268fe1f` | SIGNED | `0ae0bb34a8a78ac84bb8478169f5a5450e2515dc96c68c1d49adbc59c887d276` | `2f56c433-bc72-42b7-aae7-0d7835d5c3da` |

GET-only 复读使用最后一条：`encounter=91eb492fab6e5a2d` `patient=767cdf222268fe1f`。

## 5. FEFO 与收费是两条独立失败关闭面

容器 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID` 仍为 36 位 UUID（`ERP_TENANT_IS_CLN_PROD=0`，`ERP_CLINIC_IS_CLN_MAIN=0`）。

历史 docker 日志（2026-09-21T08:52:15Z 与 08:53:30Z）：

- `GET /v1/billing/service-items` **403** `errorCode=CLINIC_ERP_MAPPING_SCOPE_MISMATCH`
- `GET /v1/encounters/:id/dispense-verification` **200**（无 billing 同码）

2026-09-21 19:05 GMT+8 GET-only 真实 Chrome（`ACI0251_RECEIPT_ONLY=PASS`）：

- `GET /v1/encounters/:id/dispense-verification` **HTTP 200**
  - `FEFO_CORRELATION=0eb1ad84-79f5-41fd-8759-82b706537151`
  - `FEFO_OUTCOME=UNAVAILABLE`
  - `FEFO_MAPPING_OUTCOME=UNAVAILABLE`
  - `FEFO_BLOCK_CODE=INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`
  - `FEFO_RECOMMENDED=absent`；未进入批次/仓库/单位换算读模型
- `GET /v1/billing/service-items?active=true` **HTTP 403**
  - `BILLING_ERROR_CODE=CLINIC_ERP_MAPPING_SCOPE_MISMATCH`
  - `BILLING_CORRELATION=9a4f0d38-b20a-4458-bbb4-8ce09f26d793`

静态合同：`MappedClinicProfileReadPort` 在 `lookupClinicErpMapping` 不匹配时返回 `not-configured`，发药预览因此在时区门失败关闭；`DurableErpBillingProvider.requireMapped` 则直接抛 403。同一上游作用域不一致，**两个不同 error/block code**。对齐 `CLINIC_ERP_*` 后是否同时解除，仍须新的所有者授权才能验证。未读到 FEFO 推荐批次、效期或可用量。

## 6. 环境核验

- live/ready HTTP 200；回环 `https://clinic.boonai.cn/` 200；Dex discovery 经 Nginx 200
- ERP `frappe.ping` 200
- Nginx SHA-256 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`
- 公网 `82.156.85.60:80/443` HTTP 000 DROP
- GET-only 后：`staff_session=24`；发药/库存/收费仍为 0；SIGNED 仍为 3

## 7. 安全下一步

由非 `cursor@host` 在干净 detached worktree 复核本 candidate（parent `c41db18`）并只读重算上述哈希与 FEFO/收费分列收据。禁止对齐 `CLINIC_ERP_*`、续跑发药/收费写入、push 或宣称 `E2E-VERIFIED` / `PRODUCTION-READY`。保持 `GO_LIVE_WITHHELD`。
