# ACI-0187 实施者自证（不是独立验收）

- 实施者：`codex@host`
- 交付基线：`93f1db322a44efe14718eaccccf3266430e91ddb`
- 实施提交：`929cfdef68323fec72f7da57c9f21185117e8e6e`
- 实施 tree：`894de218c4b3a675f412d3675d5b452cbbdb1d53`
- 隔离分支：`codex/aci-0187-t09-reliability`
- 时间：2026-09-12 +08:00

## 红绿证据与已证明行为

- 收款 timeout-after-success 红测先证明重试生成不同 Payment Entry 身份；修复后 tenant、clinic、收费单和调用方幂等键稳定派生同一 ERP `sourceEventId` / `idempotencyKey`。
- 退款同类红测独立失败后转绿；没有仅凭共享实现推断退款安全。
- 临床 `OUTCOME_UNKNOWN` 收到迟到普通失败的红测先从待对账集合消失；修复后状态保持 unknown，仍可由精确外部事实收敛成功。
- 正式处方已签署但成功审计失败的公开 HTTP 红测先返回 `409`；修复后同一签方 key 返回既有 `SIGNED`，不再次调用 MedicationRequest 同步。不同 key 仍由 durable 仓储校验。
- 同 key 并发收款回归证明并发请求使用单一 ERP 操作身份。

## 实际检查

- `pnpm --filter @ai-clinic/integration test:t09-reliability`：11 files / 123 tests PASS。
- `pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `pnpm --filter @ai-clinic/integration build`：PASS。
- `pnpm lint`：PASS。
- Integration 全量首次与 build 并行运行时：117 files PASS、10 files 因默认 5 秒超时失败；843 tests PASS、10 timeout failures、20 skipped。失败分散在未改路由的首测，无断言差异。
- 随后不与 build 争用并限制 `--maxWorkers=4` 重跑 Integration 全量：127 files PASS、10 live files skipped；853 tests PASS、20 skipped。
- `pnpm scan:sensitive-logs`（含 self-test）：PASS。
- `pnpm format:check` 与 `git diff --check`：PASS。
- agent governance：PASS。WorkItem 与 handoff 检查在固化实现 SHA 前只报告预期缺失的 AgentOutput/Task Handoff；最终交接提交将补齐后重跑。

## 未运行、未证明或未授权

- Docker Desktop daemon 不可用；未启动任何实验室，也未运行真实 PostgreSQL 并发、Medplum 5xx/断网或 ERPNext timeout-after-success 注入。
- 默认矩阵使用受控系统边界 fake/contract；不构成第三方 `INTEGRATION-VERIFIED`、浏览器 `E2E-VERIFIED`、T-09 完成或 `PRODUCTION-READY`。
- 未执行独立 ValidationReport、所有者最终验收、merge、push origin、deploy、DNS、真实数据或真实试点。
