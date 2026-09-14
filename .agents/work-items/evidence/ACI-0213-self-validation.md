# ACI-0213 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 草稿评估从服务端临床事实与 Patient `birthDate` 生成只读 snapshot，拒绝客户端 `patientContext`。
- 空过敏史是 `NOT_ESTABLISHED`，不是 NKA；已确认 NKA 与空史可区分；NKA+活动过敏为冲突。
- 不完整检查族不得 `PASS`；UI 不得显示「核心安全规则已覆盖」。
- 草稿 content hash 与 snapshot input hash 绑定；现场事实变化后签方失败关闭。
- 未改 `clinic-p0-core-v1.json`。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`safety-fact-snapshot`、`prescriptions`、`prescription-safety`、`clinical-safety-regression.suite`：**通过**（48 tests）。
- Doctor Web 定向 Vitest：`AppPrescriptionPanel`：**通过**（5 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**。

未运行：真实 Medplum 过敏/诊断读取、Postgres 迁移 0034、完整 Integration/Doctor Web 套件、云 E2E、独立 ValidationReport、浏览器实机预览。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
