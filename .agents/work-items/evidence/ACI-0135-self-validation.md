# ACI-0135 自验证证据

- 候选：`cursor/aci-0135-migration-reconcile-rollback@cb37abc7250952cfb37baa66edb12fcae562e88d`
- 树：`53d8eca623bdc8118e84f7318c483b6a6ae7cb30`
- 基线：`delivery/dlv00-clean-baseline@00b8de3e108577eec0226e73233da7a41119bb82`
- 工作树：`C:/Temp/aci0135-migration-lab`
- 实施者：`cursor@host`（未自我最终验收）
- 证据等级：`TESTED` + `ISOLATED_MIGRATION_LAB`；不是 `INTEGRATION-VERIFIED` / `E2E-VERIFIED` / `PRODUCTION-READY`

## 命令与结果

| 检查                                                                         | 结果                                                                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `node scripts/migration-lab/run-migration-lab.mjs --self-test`               | PASS                                                                                                       |
| `node scripts/migration-lab/run-migration-lab.mjs`（隔离 Docker PostgreSQL） | PASS：18 个迁移前滚、幂等重放、故意失败回滚、校验和冲突 fail-closed；对账 `OPEN_GAP` 且 `autoRepair=false` |
| 残留容器 `docker ps -a --filter name=aci0135`                                | 无残留                                                                                                     |
| `corepack pnpm -r --if-present run typecheck`                                | 4 projects Done                                                                                            |
| ESLint `scripts/migration-lab/run-migration-lab.mjs`                         | 0 errors                                                                                                   |
| Prettier 触碰文件                                                            | PASS                                                                                                       |
| `corepack pnpm -r --if-present run test`                                     | Integration 85 passed / 3 skipped（558 passed / 2 skipped）；Doctor Web 3 files / 26 passed                |
| `corepack pnpm -r --if-present run build`                                    | Integration tsc PASS；Doctor Web vite build PASS                                                           |
| `git diff --check`                                                           | PASS                                                                                                       |
| `check-sensitive-logs.mjs`                                                   | SELFTEST=PASS；SCAN=PASS                                                                                   |
| 治理三检                                                                     | PASS                                                                                                       |

## 边界

- 未改写 `0001`–`0018`。
- 未连接真实 Medplum/ERPNext/OIDC 或患者数据。
- 未把 ACI-0125 单位换算写入 SQL。
- 未启动 D-06A 真实数据迁移。
- 实施者未自我最终验收；未 merge、未 push origin、未部署。
