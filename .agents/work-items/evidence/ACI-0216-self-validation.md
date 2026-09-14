# ACI-0216 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 已签处方 + UNIQUE 映射后自动展示 ERP FEFO 推荐批次、效期、可用基础数量和分配数量；默认最早有效期可用批次。
- 核验与过账绑定 allocation identity；过账前重读快照，版本变化 `409 FEFO_SNAPSHOT_STALE`。
- 过期 / 隔离 / 召回 / 不足 / 换算缺失 / 快照过期 / ERP 不可用失败关闭。
- 普通流程不得手填批次、效期或库存主数据。护士不扩大 `INVENTORY_STATUS_READ`。
- 核验、扣库、打印标签仍分离。FEFO 不影响开方或 Safety Engine。
- 未改 `clinic-p0-core-v1.json`。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`dispensing`、`stock-posting`、`inventory-batch-read-model`、`clinical-drug-erp-mapping`（领域+路由）、`dispense-labels`、`dispense-label`、`dispense-verification-repository`、`clinical-safety-regression.suite`、`migration-numbering`、`authorization`、`audit-coverage-catalog`：**通过**（14 files / 93 tests）。
- Doctor Web 定向 Vitest：`AppPrescriptionPanel`：**通过**（8 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**（仅既有 CRLF 提示）。
- `validate:work-items` / `validate:handoffs`：**通过**。

未运行：真实 ERP 批次 HTTP、云 E2E、完整 Integration/Doctor Web 套件、独立 ValidationReport、浏览器实机预览。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
