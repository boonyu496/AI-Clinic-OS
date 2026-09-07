# ACI-0116 实施者自验

- 执行者：`cursor@host`
- 时间：2026-09-06 17:12 +08:00
- 工作树：`C:/Temp/aci0116-clinical-history`
- 分支：`cursor/aci-0116-clinical-history`
- exact commit：`832c5a04083f08ee59ce24c8990213cab35f75f3`
- 基线：`delivery/dlv00-clean-baseline@857e6d602d13a75d39780c0ab1be98b32a1ea5da`
- 结论：隔离工作树自验通过。本文件是实施者自证，**不是**独立复核，**不得**由 `cursor@host` 最终验收。live Medplum 因本机无 `.env.integration-lab` 而跳过，不得标注 `INTEGRATION-VERIFIED`。

## 命令

在 `C:/Temp/aci0116-clinical-history`：

- `corepack pnpm -r --if-present run typecheck` → PASS
- `npx eslint .` → PASS（无输出，exit 0）
- `npx prettier --check`（改动文件）→ PASS
- `corepack pnpm --filter @ai-clinic/integration test` → 45 files / **315 passed** / 2 skipped
- `corepack pnpm --filter @ai-clinic/doctor-web test` → **16 passed**
- `corepack pnpm -r --if-present run build` → PASS
- `git diff --check` → PASS
- `git rev-parse HEAD` → `832c5a04083f08ee59ce24c8990213cab35f75f3`

## 未运行

- `ACI0139_LIVE_INTEGRATION=true` 合成 Medplum live：共享仓库与隔离 worktree 均无 `.env.integration-lab`，2 项 live 测试 skip
- 浏览器 E2E、部署、生产使用

## 安全边界

- Medplum/FHIR 仍为唯一临床事实源；历史视图只读聚合
- 空集合为 `NO_CONFIRMED_RECORD`，不是 NKA/无疾病
- `CLINICAL_HISTORY_READ` 仅 DOCTOR+PHYSICIAN；护士与管理员 403
- `CLINICAL_HISTORY_VIEWED` 失败关闭 503，不返回数据
- 跨范围 Encounter 404，不泄露存在性
