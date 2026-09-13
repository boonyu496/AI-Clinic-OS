# ACI-0208 预览收费/发药接线自证

状态：`TESTED`（合成预览 HTTPS + 合成 ERP）。不是 `E2E-VERIFIED`、`CONTROLLED_PILOT_READY` 或 `PRODUCTION-READY`。无真实患者。未解析 `clinic.boonai.cn`。未 push origin。

## 范围

项目所有者授权：在现有两台把收费发药用演示数据接到预览。基线 `delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`。隔离树 `C:/Temp/aci0208-preview-billing-dispense`。

## 已核实的运行时事实

- 公网 `https://clinic-preview.boonai.cn/api/health/ready`：`clinicalPlatform=ok`，`identityRuntime=production_verified`，`erpPlatform=configured`，`clinicErpHttp=configured`，`clinicalWriteStores=configured`，`patientConfirmation=configured`，`todayBoard=configured`。
- 映射非密值：`tenant-local` / `clinic-local`，公司 `AI Clinic Synthetic`，库位 `Stores - ACS`，客户 `ACI0147-SYNTH-CUSTOMER`，时区 `Asia/Shanghai`。容器 `ERPNEXT_BASE_URL=http://172.19.0.1:8104` 可 ping ERP；`host.docker.internal:8104` 失败。
- 仍使用 legacy 共享 `ERPNEXT_API_KEY`；分离 inventory/billing key 为空。本切片未轮换 secret。
- 前端 `current` → `cloud-test-3b2aaa5-oidc`，静态资源含「办理接诊收费 / 查看单据」「确认发药核验」「经营收费来源已就绪」。

## 合成收费

主机内 Dex password grant + `POST /v1/staff-identity/sessions` 后：

1. `GET /v1/billing/service-items?active=true` 先返回 1 条 `ACI0147-SYNTH-CONSULT`。
2. 创建收费单 `DRAFT` → 过账 `POSTED` → 现金付款 `POSTED` / `PAID`。
3. 补 `ACI0146-SYNTH-DRUG` Standard Selling 价目后，服务项目变为 2 条。

口令与 token 未打印、未入库。

## 合成发药准备

- ERP Item：`ACI0146-SYNTH-DRUG`（库存）与 `ACI0147-SYNTH-CONSULT`（非库存）。
- 批次 `ACI0146-SYNTH-BATCH`，效期 `2027-12-31`，Bin 数量约 24。
- `GET /v1/inventory/erp-items/ACI0146-SYNTH-DRUG/fefo-preview?requestedQuantity=1&requestedUnit=Nos&unitRole=DISPENSE` → `200` / `allocationStatus=PREVIEW_COMPLETE` / 1 条分配。
- 未跑完整浏览器签方→发药核验→库存扣减 E2E。医生试用时 ERP 药品编码填 `ACI0146-SYNTH-DRUG`，核验批次填 `ACI0146-SYNTH-BATCH`。药品编码可填 `PARACETAMOL`（安全规则码）。本地 `drug_catalog_item` 检索 `PARA` 为 0，不影响手填编码。

## 未做 / 不得声称

- 未升配，未购成都机，未改 `clinic.boonai.cn`
- 未重跑 ACI-0146 全量 bootstrap（会轮换 API secret）
- 未把 ERP 凭据改为 ACI-0180 分离模式
- 不是真实患者、不是生产账本、不是 `PRODUCTION-READY`
