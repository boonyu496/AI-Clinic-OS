# ACI-0152 实施者自证（非独立复核）

- 时间：2026-09-09 23:15 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@8ad2f95fd41a309072615bc3e500fb26590fb6d7`
- 分支 / worktree：`cursor/aci-0152-fastify-security` @ `C:/Temp/aci0152-fastify-security`
- 数据分类：无患者数据；仅 Fastify 直接依赖钉版本、锁文件与治理证据

## 根因与最小修复

- Integration 直接依赖 `fastify@5.11.3`，落入 GHSA-w2qp-rph6-63g4（根级原始类型 schema 校验绕过）与 GHSA-3m5p-2c4r-xxw2（numeric `trustProxy` 伪造 `X-Forwarded-*`）的受影响区间；官方补丁起点为 `fastify@5.12.1`。
- npm 当前 5.12.x 最新为 `5.12.3`，覆盖 5.12.1 两个中危以及 5.12.2 后续安全补丁（GHSA-9q9j-q6p8-xq58、GHSA-hwr6-493r-vm6h、GHSA-p68q-wchp-6fh7、GHSA-667r-xxjv-c9mm）。
- 仓库 `buildApp` 未设置 `trustProxy`，请求体校验走 Zod 对象，不使用 Fastify 根级原始类型 body schema。仍须升级父依赖关闭审计公告。
- 最小实现：`services/integration/package.json` `fastify` `5.11.3`→`5.12.3`，并更新 `pnpm-lock.yaml`。传递更新仅限 Fastify 树：`fast-uri` 3.1.5→3.1.7 / 4.1.2→4.1.4、`fastq` 1.20.1→1.20.3、`find-my-way` 9.7.0→9.9.0。无 override、无 Fastify 6、无业务代码。

## 已执行检查与结果

| 检查                                                      | 结果                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| `corepack pnpm why fastify -r`                            | PASS：仅 `fastify@5.12.3` ← `@ai-clinic/integration`                  |
| `corepack pnpm why fast-uri -r`                           | PASS：仅 `fast-uri@3.1.7` 与 `fast-uri@4.1.4`                         |
| `corepack pnpm audit --prod --audit-level=moderate`       | PASS：No known vulnerabilities found                                  |
| `corepack pnpm audit:dependencies`                        | PASS（high 阈值）：No known vulnerabilities found                     |
| `corepack pnpm --filter @ai-clinic/integration test`      | PASS：91 files passed、9 skipped；635 tests passed、19 skipped        |
| `corepack pnpm --filter @ai-clinic/integration typecheck` | PASS                                                                  |
| `corepack pnpm --filter @ai-clinic/integration build`     | PASS                                                                  |
| `corepack pnpm lint`                                      | PASS                                                                  |
| `corepack pnpm typecheck`                                 | PASS：Integration、UI、Doctor Web                                     |
| `corepack pnpm test`                                      | PASS：Integration 91/635；Doctor Web 5 files / 35 tests               |
| `corepack pnpm build`                                     | PASS：Integration 与 Doctor Web                                       |
| `corepack pnpm verify`                                    | 未声称全绿：基线既有 `format:check` 债务；本任务文件另做定向 Prettier |
| `git diff --check`                                        | PASS                                                                  |

## 证据边界与剩余风险

- 该结果证明当前生产依赖审计在 moderate 阈值下不再报告 Fastify 两个目标中危，并通过本地 Integration 回归；不等于真实平台 E2E 或生产就绪。
- Fastify 升级同时把 `fast-uri` 提升到 ACI-0151 已复核的补丁版。ACI-0151 仍是未合入的独立候选；本工单不代替其验收/合入。
- 候选仅为实施者自证，状态保持 `AWAITING_VALIDATION`；须由非 `cursor@host` 主体针对 exact candidate 独立复核后，再由项目所有者决定是否接受与合入。
- 未 merge、未 push、未 deploy。
