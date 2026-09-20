# ACI-0250 候选提交（44fc8be）非实施者七步法隔离独立复核报告

- 报告编号：`VR-025002`
- 工单编号：`ACI-0250`
- 实施主体：`codex@host`（非复核者）
- 独立复核主体：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 时间：2026-09-20 22:30 GMT+8
- 候选提交 SHA：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 父提交 SHA：`c977a6f8913c661ed5e162505426abb0e2446697`
- 产品基线 SHA：`e937b3b09499463f4a2cd4fd9f903f993a0969e9`
- 隔离复核目录：`C:\Temp\clinic-aci0250-review-44fc8be`
- 证据等级：`EXACT_SHA_ISOLATED_CHECKOUT_MOCK_AND_STATIC`（真实 PostgreSQL / 部署后浏览器未验）
- **裁决结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

---

## 0. 执行摘要

独立复核者 `cursor@host` 在干净隔离 worktree 检出 exact SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`。该提交是 VR-025001 的格式返修：仅治理文件与 Prettier，相对父提交 `c977a6f` **无 Integration 产品代码 diff**。MFA 失败关闭比较仍为 `mfaVerifiedAt < issuedAt`。

VR-025001 的 P1-1 / P1-2 已关闭：两个原失败文件及自 `e937b3b0` 起的全部候选文件（`AI-HANDOFF.md` 在 prettierignore 中除外）`npx prettier --check` 退出码 0。隔离测试、typecheck、build、治理与 `git diff --check` 均通过。

技术复核 **PASS**。高风险切片交项目所有者人类门禁。未 merge、未 push、未 deploy。不得把本次结论升级为 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

---

## 1. 独立运行分层检查汇总

| 检查项             | 命令 / 取证                                           | 结果           | 关键事实                                                                    |
| :----------------- | :---------------------------------------------------- | :------------- | :-------------------------------------------------------------------------- |
| 隔离 SHA / 父提交  | `git rev-parse HEAD`、`git log -1`                    | **PASS**       | HEAD=`44fc8be9…`；父提交=`c977a6f8…`                                        |
| VR-025001 范围     | `git diff --name-status c977a6f..HEAD`                | **PASS**       | 10 个路径，全在 `.agents/work-items/**` 与 `AI-ONDUTY.md` / `AI-HANDOFF.md` |
| 产品代码未改       | `git diff c977a6f..HEAD -- services/integration/src`  | **PASS**       | 空 diff；策略解析器相对父提交无变化                                         |
| `git diff --check` | `c977a6f..HEAD` 与 `e937b3b0..HEAD`                   | **PASS**       | 退出码 0                                                                    |
| Prettier P1 闭环   | 原失败两文件 `--check`                                | **PASS**       | `task-requests/ACI-0250.json`、`HANDOFF-INDEX.md`                           |
| Prettier 全候选集  | `e937b3b0..HEAD` 除 prettierignore 的 `AI-HANDOFF.md` | **PASS**       | All matched files use Prettier code style                                   |
| 工单与治理         | work-items / handoffs / governance                    | **PASS**       | work-items PASS；handoffs PASS（tasks=123）；governance PASS（agents=13）   |
| 敏感日志           | `check-sensitive-logs.mjs` + 相对父提交 diff          | **PASS**       | 无口令 / TOTP 种子 / 私钥                                                   |
| 冻结依赖           | `corepack pnpm install --frozen-lockfile`             | **PASS**       | 隔离目录独立安装                                                            |
| 聚焦回归           | staff-identity 四文件                                 | **PASS**       | `35 passed / 11 skipped`                                                    |
| Integration 全量   | `pnpm --filter @ai-clinic/integration test`           | **PASS**       | `205 passed / 14 skipped` 文件；`1434 passed / 36 skipped` 用例             |
| typecheck / build  | `tsc --noEmit`、`tsc -p tsconfig.json`                | **PASS**       | 退出码 0                                                                    |
| MFA 失败关闭       | 静态源码                                              | **PASS**       | bearer 与 cookie-resume 仍拒绝更早的 `mfaVerifiedAt`                        |
| 真实 PostgreSQL    | 无 `TEST_DATABASE_URL`                                | **UNVERIFIED** | 11 项 skip；mock 不是真库                                                   |
| 部署后浏览器 P0    | 未授权、未执行                                        | **UNVERIFIED** | 临床主机仍运行旧代码                                                        |

---

## 2. VR-025001 返修核对

1. P1-1：`evidence_kinds` 已按 Prettier 折行；语义未改。
2. P1-2：`HANDOFF-INDEX.md` 表格空格已格式化；工单状态语义未改为 ACCEPTED。
3. 额外纳入 VR-025001 报告与所有者格式返修授权，符合返修授权范围，未改产品代码。

---

## 3. 未验证边界与剩余风险

1. 真实 PostgreSQL 子套件未跑。
2. 候选未部署；临床主机仍为旧时间戳行为。
3. 登录后 P0 真实浏览器走查未完成。
4. `GO_LIVE_WITHHELD`；`LIVE_IDP_WITHHELD`。
5. 实施者不得自我最终验收。

工单保持待人类门禁。部署、push、公网 DNS/80/443 仍禁止，除非所有者另行授权。
