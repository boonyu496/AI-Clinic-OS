# ACI-0153 实施者自证

- Work item：ACI-0153
- 实施主体：`cursor@host`
- 验证主体：`ci-gate@host`（CI `format:check`；低风险不强制另一 AI 独立复核）
- 隔离工作树：`C:/Temp/aci0153-prettier-format`
- 分支：`cursor/aci-0153-prettier-format`
- 起始基线：`delivery/dlv00-clean-baseline@8ad2f95fd41a309072615bc3e500fb26590fb6d7`
- 证据等级：`TESTED / implementer self-validation + format:check`；不是独立 ValidationReport，也不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`

## 范围

基线 `prettier --check .` 失败 16 个文件，全部为治理 JSON/Markdown 换行或表格对齐，以及 `AI-ONDUTY.md` 表格列宽。已 `prettier --write`。无业务逻辑、API、迁移、权限或临床安全契约变更。

## 命令结果

| 命令                                                   | 结果                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------- |
| `prettier --check .`（格式化前）                       | FAIL，16 files                                                        |
| `prettier --write` 上述 16 文件后 `prettier --check .` | PASS：All matched files use Prettier code style                       |
| `git diff --check`                                     | PASS                                                                  |
| `corepack pnpm validate:agent-governance`              | PASS，agents=13                                                       |
| `corepack pnpm validate:work-items`                    | PASS                                                                  |
| `corepack pnpm validate:handoffs`                      | PASS，tasks=26                                                        |
| `corepack pnpm scan:sensitive-logs`                    | PASS                                                                  |
| `corepack pnpm validate:deployment-security`           | PASS（development/test scope only）                                   |
| `corepack pnpm test:recovery-drill`                    | PASS（self-test）                                                     |
| `corepack pnpm test:migration-lab`                     | PASS（self-test）                                                     |
| `corepack pnpm test:p0-rehearsal`                      | PASS（self-test）                                                     |
| `corepack pnpm test:pilot-monitor`                     | PASS（self-test）                                                     |
| `corepack pnpm test:go-live-decision`                  | PASS（self-test）                                                     |
| `corepack pnpm lint`                                   | PASS                                                                  |
| `corepack pnpm typecheck`                              | PASS                                                                  |
| `corepack pnpm test`                                   | PASS：Integration 91 files / 635 tests；Doctor Web 5 files / 35 tests |
| `corepack pnpm build`                                  | PASS                                                                  |
| `corepack pnpm verify`                                 | FAIL at `audit:dependencies`：既有 `fast-uri` 高危（ACI-0151 范围）   |

未跑真实平台 E2E、浏览器登录、`ls-remote`、merge、push 或 deploy。

## 残留风险

- 全量 `verify` 仍被交付基线既有 `fast-uri` 审计债务阻断；该债务属于 ACI-0151，不在本工单。
- 格式化改变历史治理文件字节，指向这些文件的旧 `integrity_sha256` 可能过期；默认校验只对在岗工单做内容哈希核验。
- 候选未合入、未 push、未部署。
