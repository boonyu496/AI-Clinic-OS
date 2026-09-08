# ACI-0136 自验证

- 日期：2026-09-08
- 实施主体：`cursor@host`
- 隔离工作树：`C:/Temp/aci0136-rehearsal-lab`
- 分支：`cursor/aci-0136-synthetic-rehearsal-training`
- 基线：`delivery/dlv00-clean-baseline@9f48cf6e6fd45b2b2ddcb40d70b180f991c0fbfa`

## 命令与结果

| 命令                                                                                                     | 结果                                                                                |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `node testing/rehearsal/run-p0-rehearsal.mjs --self-test`                                                | PASS；SOLO 16 步、MICRO、降级、10 项禁止动作失败关闭                                |
| `corepack pnpm -r --if-present run typecheck`                                                            | PASS；4 projects                                                                    |
| `corepack pnpm exec eslint .`                                                                            | PASS；0 errors                                                                      |
| `corepack pnpm exec prettier --check testing/ docs/ package.json .github/workflows/agent-governance.yml` | PASS                                                                                |
| `corepack pnpm -r --if-present run test`                                                                 | PASS；Integration 85 files / 558 passed / 2 skipped；Doctor Web 3 files / 26 passed |
| `corepack pnpm -r --if-present run build`                                                                | PASS                                                                                |
| `corepack pnpm scan:sensitive-logs`                                                                      | PASS                                                                                |
| `corepack pnpm validate:work-items` / `validate:handoffs` / `validate:agent-governance`                  | PASS                                                                                |

## 未运行

- 未连接真实 Medplum / ERPNext / OIDC
- 未跑浏览器 E2E 或设备打印
- 未跑 `pnpm verify` 全量（既有 `fast-uri` 与历史格式问题会阻断）
- 未 merge、未 push、未部署

## 证据等级

`TESTED`。不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。实施者未自我最终验收。
