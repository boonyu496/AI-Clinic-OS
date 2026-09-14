# ACI-0215 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 本诊所唯一 ACTIVE 映射只读展示 ERP 商品、规格与发药单位；医生不再手填两套编码。
- 无映射、停用、歧义、跨诊所或编码不一致时库存发药失败关闭，且不得查询 ERP 库存。
- 诊所管理员人工确认映射；医生/护士不能写映射，也不能借此签方。
- 发药核验盖章 mapping version。无映射仍可病历与签方。
- 未改 `clinic-p0-core-v1.json`。未实现 FEFO 选批。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`clinical-drug-erp-mapping` 领域 + 路由、`authorization`、`audit-coverage-catalog`、`migration-numbering`、`clinical-write-runtime`、`dispensing`、`stock-posting`、`dispense-labels`、`drug-catalog`、`clinical-safety-regression.suite`、`clinic-admin`、`dispensing` 领域、`prescription`：**通过**（14 files / 95 tests）。
- Doctor Web 定向 Vitest：`AppPrescriptionPanel`、`AppDrugErpMappingPanel`：**通过**（8 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**（仅既有 CRLF 提示）。
- `validate:work-items` / `validate:handoffs`：**通过**。

未运行：Postgres 迁移 0036、云诊所 ACTIVE 映射回填、云 E2E、完整 Integration/Doctor Web 套件、独立 ValidationReport、浏览器实机预览。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
