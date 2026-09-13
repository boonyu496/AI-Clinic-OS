# ACI-0130 自验证证据

隔离候选：`cursor/aci-0130-void-refund-daily-close@494a9ae190ca9b1860ce2ad0559b190e78faa0fe`（tree `324c1d4b586d6d304e708c83ee1f0fcf107a59d5`）
基线：`delivery/dlv00-clean-baseline@4605a6807e85df71ad117913817217fa80159ee5`

## 命令与结果

- `corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/billing.test.ts src/routes/billing.test.ts src/domain/authorization.test.ts src/adapters/construction/unconfigured-billing-provider.test.ts`：4 files / 36 passed
- `corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/App.test.tsx`：1 file / 17 passed
- `corepack pnpm -r --if-present run typecheck`：PASS
- 触碰文件 ESLint：0 errors
- 触碰文件 Prettier `--check`：PASS（含 ADR-019 格式化）
- `corepack pnpm -r --if-present run test`：Integration 75 files passed / 3 skipped（519 passed / 2 skipped）；Doctor Web 3 files / 24 passed
- `corepack pnpm -r --if-present run build`：PASS
- `git diff --check`：PASS

## 覆盖

- 未付款过账单作废保留原单与原因
- 有净收款时作废 `BILLING_VOID_REQUIRES_FULL_REFUND`；先退款再 `REVERSAL` 作废
- 超退 `BILLING_REFUND_EXCEEDS_PAID`；原付款记录保留
- 日结聚合已过账/实收/欠款/退款/作废笔数；`varianceMinor=0` 且 `varianceAdjusted=false`
- 护士可退款，作废与日结 403；AI 403
- 未配置 Provider 仍 503

## 未运行 / 未声称

- 未连接真实 ERPNext；不得声称 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 实施者未自我最终验收
