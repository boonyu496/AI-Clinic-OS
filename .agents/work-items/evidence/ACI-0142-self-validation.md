# ACI-0142 自验证证据

- 候选：`cursor/aci-0142-audit-coverage-log-scan@1fcf5138b4052f7afe09be7cc3a3ad9286570f44`
- tree：`44414bc7dd24d224894b6a36e6eddec9196d6302`
- 基线：`delivery/dlv00-clean-baseline@ae15e79fc5e28021c34614619938c10a1411b6d3`
- 工作树：`C:/Temp/aci0142-audit-coverage`
- 实施者：`cursor@host`（未自我最终验收）

## 命令与结果

| 检查 | 结果 |
| ---- | ---- |
| 定向 Vitest（coverage catalog / redaction / operational logger） | 3 files / 9 passed |
| `pnpm scan:sensitive-logs` | SELFTEST=PASS；SCAN=PASS |
| Integration `vitest run` | 85 files passed / 3 skipped；558 passed / 2 skipped |
| Doctor Web `vitest run` | 3 files / 26 passed |
| `pnpm --filter @ai-clinic/integration run typecheck` | PASS |
| ESLint 触碰 TS/JS | 0 errors |
| Prettier 触碰文件 | PASS |
| `pnpm -r --if-present run build` | Integration tsc PASS；Doctor Web vite build PASS |
| `git diff --check` | PASS |
| `git merge-base --is-ancestor ae15e79 HEAD` | PASS |

未运行：真实端口扫描、TLS 握手、备份恢复演练、Medplum/ERP 联调、`pnpm verify` 全量（其中 format:check 全仓与 audit:dependencies 未作为独立全仓 verify 重跑；依赖锁未改）。

## 边界

- 覆盖目录不是第二套审计存储。
- 运营日志 best-effort，不替代审计 503 fail-closed。
- 未关闭 TLS/备份/端口扫描（ACI-0134）或迁移回滚（ACI-0135）。
- 不得声称 INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY。
