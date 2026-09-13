# ACI-0129 实施者自验证

- 工作项：ACI-0129
- 实施主体：`cursor@host`
- 隔离分支：`cursor/aci-0129-billing-payment`
- 候选提交：`4605a6807e85df71ad117913817217fa80159ee5`
- tree：`6a4d62e0a38556d94f5577aa09944d1664c42c27`
- 基线：`delivery/dlv00-clean-baseline@8519fd67150d85af741da2b5b75b55b3409dac29`
- 工作树：`C:/Temp/aci0129-billing-payment`
- 时间：2026-09-08 11:00 GMT+8

本文件只是实施者自验证。不是独立 ValidationReport，不是最终验收，不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 命令与结果

| 检查 | 结果 |
| ---- | ---- |
| `corepack pnpm -r --if-present run typecheck` | PASS（ui / integration / doctor-web） |
| 触碰文件 ESLint | PASS |
| 触碰文件 Prettier | PASS |
| `corepack pnpm --filter @ai-clinic/integration exec vitest run` 定向 billing/authorization | PASS（31 tests） |
| `corepack pnpm -r --if-present run test` | Integration 75 files / 514 passed / 2 skipped；Doctor Web 3 files / 24 passed |
| `corepack pnpm -r --if-present run build` | PASS |
| `corepack pnpm audit --prod --audit-level=high` | 基线既有 fast-uri 公告，未引入新依赖 |

## 覆盖的行为

- ERP Item Price 快照；调用方自报价 400；缺价 409
- 非精确最小货币单位拒绝
- 草稿不可收款；过账后全额/部分付款与欠款；禁止超收
- 作废/日结 `BILLING_VOID_AND_CLOSE_NOT_IN_SCOPE`
- 护士可收款；AI 403
- 审计失败 503 且不返回收费单

## 未声称

- 未连接真实 ERPNext
- 未 merge、未 push origin、未部署
- 实施者未自我验收
