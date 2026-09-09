# ACI-0151 实施者自证（非独立复核）

- 时间：2026-09-09 22:20 +08:00
- 实施主体：`codex@host`
- 起始基线：`delivery/dlv00-clean-baseline@8ad2f95fd41a309072615bc3e500fb26590fb6d7`
- 分支 / worktree：`codex/aci-0151-fast-uri-security` @ `C:\Temp\aci0151-fast-uri-security`
- 实现提交：`0132ed4b4041bb0e32cb503c8de86f64add62f40`
- 数据分类：无患者数据；仅依赖锁文件与治理证据

## 根因与最小修复

- 原锁文件解析为 `fast-uri@3.1.5` 与 `fast-uri@4.1.2`，由 `ajv@8.20.0`、`@fastify/ajv-compiler@4.0.6` 和 `fast-json-stringify@7.0.1` 进入 `fastify@5.11.3` 的生产链。
- 三个直接上游声明分别允许 `fast-uri ^3.0.1` 或 `^4.0.0`，无需升级父依赖或添加 override。
- `corepack pnpm update fast-uri --recursive --lockfile-only` 仅把解析更新为 `3.1.7` 与 `4.1.4`，锁文件 diff 为 1 个文件、9 行新增、9 行删除。

## 已执行检查与结果

| 检查                                                      | 结果                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `corepack pnpm why fast-uri -r`                           | PASS：仅解析 `fast-uri@3.1.7` 与 `fast-uri@4.1.4`；路径仍为 Integration -> Fastify/Ajv |
| `corepack pnpm audit:dependencies`                        | PASS（高危阈值）：不再报告 `fast-uri`；残留 2 个中危均为 `fastify@5.11.3` 的独立公告   |
| `corepack pnpm audit --prod --json`                       | 归因完成：残留为 GHSA-w2qp-rph6-63g4 与 GHSA-3m5p-2c4r-xxw2，module 均为 `fastify`     |
| `corepack pnpm --filter @ai-clinic/integration test`      | PASS：91 files passed、9 skipped；635 tests passed、19 skipped                         |
| `corepack pnpm --filter @ai-clinic/integration typecheck` | PASS                                                                                   |
| `corepack pnpm --filter @ai-clinic/integration build`     | PASS                                                                                   |
| `corepack pnpm lint`                                      | PASS                                                                                   |
| `corepack pnpm typecheck`                                 | PASS：Integration、UI、Doctor Web 均通过                                               |
| `corepack pnpm test`                                      | PASS：Integration 91 files / 635 tests；Doctor Web 5 files / 35 tests                  |
| `corepack pnpm build`                                     | PASS：Integration 与 Doctor Web 构建通过                                               |
| `corepack pnpm verify`                                    | 非全绿：在既有 `format:check` 债务中止；报错列表不含 ACI-0151 文件                     |
| `git diff --check`                                        | PASS                                                                                   |

## 证据边界与剩余风险

- 该结果证明当前锁文件不再解析已知受影响的 `fast-uri` 版本，并通过本地 Integration 回归；不等于真实平台 E2E 或生产就绪。
- `fastify@5.11.3` 的 2 个中危公告仍存在，补丁要求 `fastify>=5.12.1`，属于父依赖升级与代理/校验行为回归范围，必须另开任务处理。
- 全量 `verify` 仍被基线已有的 ACI-0122/0123/0124、部分 ACI-014x 证据文件与基线 `AI-ONDUTY.md` 格式问题阻断；本任务未修改这些历史文件。`verify` 中止后，lint/typecheck/test/build 已分别独立通过。
- 候选仅为实施者自证，状态保持 `AWAITING_VALIDATION`；须由非 `codex@host` 主体针对 exact candidate 独立复核后，再由项目所有者决定是否接受与合入。
- 未 merge、未 push、未 deploy。
