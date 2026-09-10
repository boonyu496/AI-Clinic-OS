# ACI-0165 实施者自证（非独立复核）

- 工单：装配 HTTP BillingProvider、durable StockPostingRepository、诊所→ERP 映射
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0165-billing-stock-runtime`
- 实施提交：`6f3871f5d018dc6c9ccf91665009c469461cb8c4`
- 基线：`delivery/dlv00-clean-baseline@cce050574b5484cfb960490a20849e8957f49285`
- 时间：2026-09-10 +08:00

## 已证明

- 诊所映射全有才解析；部分映射变量被 config 拒绝。
- 请求 tenant/clinic 必须精确命中映射，否则 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。
- ERP writers 可单独配置；无数据库或无映射时 HTTP 运行时仍不装配。
- `DurableErpBillingProvider` 在 ERP `UNKNOWN` 时不把收费单标为已过账。
- 现金收款才调用 ERP Payment Entry；外部已确认付款 `BILLING_ERP_CASH_ONLY`。
- Postgres 收费/过账查询带 tenant_id + clinic_id。
- `/health/ready` 增加 `clinicErpHttp`。
- 定向单测 60 passed（含既有 billing 路由回归）。
- Integration `tsc --noEmit` PASS。

## 未证明

- 云上 Integration 容器重建
- live ERP HTTP 收费
- ERP 批次 Reader 装配（发药 POST 仍可能 `ERPNEXT_INVENTORY_UNCONFIGURED`）
- 发药核验仓储装配
- push origin / `clinic.boonai.cn` DNS
- 独立复核

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是第二套账；收费 JSON 是经营视图，过账事实仍在 ERPNext
