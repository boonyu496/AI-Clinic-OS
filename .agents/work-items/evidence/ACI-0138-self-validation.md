# ACI-0138 自验证

- 日期：2026-09-08
- 实施主体：`cursor@host`
- 隔离工作树：`C:/Temp/aci0138-go-live-decision`
- 分支：`cursor/aci-0138-go-live-rollback-pack`
- 基线：`delivery/dlv00-clean-baseline@4d345db06efbe69ea91456c66e4c6d3b948308a7`
- feat 候选：`1d5c071a58040cc6843a2758b00f44f9a409a506`（tree `14f32e756c52100fe258585acebb30a51be8ce88`）

## 命令与结果

| 命令                                                                                                                              | 结果                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `node infra/operations/go-live-decision/run-go-live-decision.mjs --self-test`                                                     | PASS；13 上线条件、5 回退动作、12 项 BLOCKED、`GO_LIVE_FORBIDDEN`、`PRODUCTION_READY_FORBIDDEN` |
| `corepack pnpm -r --if-present run typecheck`                                                                                     | PASS；4 projects                                                                                |
| `corepack pnpm exec eslint .`                                                                                                     | PASS；0 errors                                                                                  |
| `corepack pnpm exec prettier --check docs/ package.json .github/workflows/agent-governance.yml infra/operations/go-live-decision` | PASS                                                                                            |
| `corepack pnpm -r --if-present run test`                                                                                          | PASS；Integration 85 files / 558 passed / 2 skipped；Doctor Web 3 files / 26 passed             |
| `corepack pnpm -r --if-present run build`                                                                                         | PASS                                                                                            |
| `corepack pnpm scan:sensitive-logs`                                                                                               | PASS                                                                                            |
| `corepack pnpm validate:work-items` / `validate:handoffs` / `validate:agent-governance`                                           | PASS                                                                                            |

## 未运行

- 未连接真实 Medplum / ERPNext / OIDC
- 未跑浏览器 E2E 或设备打印
- 未签署第 13.2 节正式上线或启动生产
- 未跑 `pnpm verify` 全量（既有 `fast-uri` 与历史格式问题会阻断）
- 未 merge、未 push、未部署

## 证据等级

`TESTED`。不是 `CONTROLLED_PILOT_READY`、`INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。实施者未自我最终验收。
