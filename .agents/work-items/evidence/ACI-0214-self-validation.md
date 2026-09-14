# ACI-0214 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 医生用中文名 / `search_terms` 拼音 / 商品名检索本诊所 `GET /v1/drugs`，不手填英文内部编码。
- 选中目录项后在紧凑卡片填写剂量、单位、途径、频次、疗程、总量、发药单位；无隐藏 `oral / once / 1 日` 默认值。
- 服务端按目录 `clinicalCode` 盖章显示名与中文用法标签；空临床编码、目录外或停用药品失败关闭。
- 打印候选 `d05-rx-print-v2` 含总量与发药单位。不建立临床-ERP 映射（R5）。
- 未改 `clinic-p0-core-v1.json`。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`prescription-usage`、`prescription`、`prescription-print`、`clinical-safety-regression.suite`、`safety-fact-snapshot`、`clinic-p0-core-rule-pack`、`prescriptions`、`local-drug-catalog-provider`、`drug-catalog`、`dispensing`、`dispense-label`、`stock-posting`：**通过**（15 files / 114 tests）。
- Integration 安全引擎：`prescription-safety` 领域 + 路由：**通过**（23 tests）。
- Doctor Web 定向 Vitest：`AppPrescriptionPanel`、`a11y-layout`：**通过**（13 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**（仅既有 CRLF 提示）。

未运行：Postgres 迁移 0035、云目录 `clinicalCode` 回填、云 E2E、完整 Integration/Doctor Web 套件、独立 ValidationReport、浏览器实机预览。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
