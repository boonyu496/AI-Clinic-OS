# ACI-0132 自验证证据

实施主体：`cursor@host`
候选：`ae15e79fc5e28021c34614619938c10a1411b6d3`（tree `168c4ba357ef590b4eed36c16d9c86700fc1850f`）
工作树：`C:/Temp/aci0132-print-scan-ar`
分支：`cursor/aci-0132-print-scan-opening-ar`
基线：`delivery/dlv00-clean-baseline@8f29cdc7b1b980ec31615cac1d4f7fd2a5e5eca2`
日期：2026-09-08

本文件是实施者自验证记录，不是独立 ValidationReport，也不是最终验收。

## 命令与结果

- `corepack pnpm exec vitest run`（services/integration 定向：clinic-ops-devices、billing、authorization）：PASS，53 tests
- `corepack pnpm --filter @ai-clinic/integration test`：PASS，82 files / 549 passed / 2 skipped
- `corepack pnpm --filter @ai-clinic/doctor-web test`：PASS，3 files / 26 passed
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS
- `corepack pnpm --filter @ai-clinic/doctor-web typecheck`：PASS
- 触碰文件 ESLint：PASS
- 触碰文件 Prettier：PASS
- `corepack pnpm --filter @ai-clinic/integration build` 与 Doctor Web production build：PASS

## 覆盖要点

- 设备映射拒绝 `ZEBRA_SDK`；只允许 `BROWSER_OS_PRINT` / `HID_KEYBOARD_WEDGE`
- 打印重试保持同一 `sourceId`，`mutatesSource=false`
- 扫码命中/未识别均 `autoDispense=false` 且 `autoCharge=false`
- 期初应收导入 `POSTED+UNPAID`，`priceSource=OPENING_RECEIVABLE_IMPORT`；按来源标识幂等
- 护士不能写设备映射或导入期初应收；管理员不能打印重试；AI 403
- 审计失败 503 fail-closed

## 未运行 / 不得声称

- 未连接真实打印机、标签机或扫码枪
- 未关闭 D-06B
- 未跑真实 Medplum/ERPNext 联调
- 不得声称 INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY
