# ACI-0131 自验证证据

隔离候选：`cursor/aci-0131-today-board@8f29cdc7b1b980ec31615cac1d4f7fd2a5e5eca2`（tree `082fad88855f0c89e93c965ec4eb0929fa356481`）
基线：`delivery/dlv00-clean-baseline@494a9ae190ca9b1860ce2ad0559b190e78faa0fe`

## 命令与结果

- 定向 Integration：`today-task-board` domain/routes/authorization/unconfigured provider/postgres repository mock/migration numbering：6 files / 24 passed
- `corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/App.test.tsx`：1 file / 19 passed
- `corepack pnpm -r --if-present run typecheck`：PASS
- 触碰文件 ESLint：0 errors
- 触碰文件 Prettier `--write` 后格式一致
- `corepack pnpm -r --if-present run test`：Integration 79 files passed / 3 skipped（530 passed / 2 skipped）；Doctor Web 3 files / 26 passed
- `corepack pnpm -r --if-present run build`：PASS

## 覆盖

- 投影只保存最小引用；严格 schema 拒绝病历正文、金额、药品名
- 六类聚合：待接诊、待签病历、待签方、待收费、待发药、异常；关闭项与跨诊所行不进入今日板
- 医生/护士/管理员可读；AI 403；未配置 503；审计失败 503 且不返回待办
- Doctor Web 未配置保留安全空态；已配置显示计数与异常码，不含临床/财务正文

## 未运行 / 未声称

- 未连接真实 Medplum/ERPNext；不得声称 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 生产路径仍为 `UnconfiguredTodayTaskBoardProvider`
- 实施者未自我最终验收
