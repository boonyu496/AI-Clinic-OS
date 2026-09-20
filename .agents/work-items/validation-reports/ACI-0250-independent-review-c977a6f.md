# ACI-0250 候选提交（c977a6f）非实施者七步法隔离独立复核报告

- 报告编号：`VR-025001`
- 工单编号：`ACI-0250`
- 实施主体：`codex@host`（非复核者）
- 独立复核主体：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 时间：2026-09-20 22:18 GMT+8
- 候选提交 SHA：`c977a6f8913c661ed5e162505426abb0e2446697`
- 父提交 SHA：`e937b3b09499463f4a2cd4fd9f903f993a0969e9`
- 隔离复核目录：`C:\Temp\clinic-aci0250-review-c977a6f`
- 证据等级：`EXACT_SHA_ISOLATED_CHECKOUT_MOCK_AND_STATIC`（真实 PostgreSQL / 部署后浏览器未验）
- **裁决结论：`FAIL / REQUEST_CHANGES`**

---

## 0. 裁决依据与前置核查

依据 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 七步法，在干净隔离 worktree 检出 exact SHA，不修改候选业务代码，不沿用实施者工作树：

1. **隔离检出（PASS）**：`git rev-parse HEAD` 为 `c977a6f8913c661ed5e162505426abb0e2446697`；父提交为 `e937b3b09499463f4a2cd4fd9f903f993a0969e9`。
2. **范围核对（PASS）**：`git diff --name-only parent..HEAD` 共 23 个路径，全部落在工单 `allowed_paths`（`.agents/work-items/**`、`AI-ONDUTY.md`、`AI-HANDOFF.md` 及所列 Integration 文件）。未纳入 `output/playwright/aci-0250`。生产策略文件 `staff-identity-policy-principal-resolver.ts` 与 `cookie-resume-principal-resolver.ts` 相对父提交无 diff。
3. **空白符门禁（PASS）**：`git diff --check e937b3b0..HEAD` 退出码 0。
4. **Prettier 门禁（FAIL）**：对候选 23 个文件执行 `npx prettier --check`，2 个文件失败。按与 VR-024902 相同的格式门禁，不得带病进入人类验收。

产品时间戳契约静态审查与隔离回归均为通过；本次 FAIL 仅由候选集 Prettier 阻断，不要求改 MFA 失败关闭比较。

---

## 1. 独立运行分层检查汇总

| 检查项                      | 命令 / 取证                                                | 结果           | 关键事实                                                                                 |
| :-------------------------- | :--------------------------------------------------------- | :------------- | :--------------------------------------------------------------------------------------- |
| 隔离 SHA / 父提交           | `git rev-parse HEAD`、`git log -1`                         | **PASS**       | HEAD 与父提交 100% 匹配                                                                  |
| 变更路径 vs `allowed_paths` | `git diff --name-only parent..HEAD`                        | **PASS**       | 23 个文件均在授权路径内                                                                  |
| `git diff --check`          | `e937b3b0..HEAD`                                           | **PASS**       | 无尾随空格或冲突标记                                                                     |
| Prettier                    | `npx prettier --check` 候选 23 文件                        | **FAIL**       | `HANDOFF-INDEX.md`、`task-requests/ACI-0250.json`                                        |
| 工单与治理                  | `check-work-items` / `check-handoffs` / `check-governance` | **PASS**       | work-items PASS；handoffs PASS（tasks=123）；governance PASS（agents=13）                |
| 敏感日志                    | `check-sensitive-logs.mjs`                                 | **PASS**       | `SENSITIVE_LOG_SCAN=PASS`；候选 diff 无口令 / TOTP 种子 / 私钥                           |
| 冻结依赖安装                | `corepack pnpm install --frozen-lockfile`                  | **PASS**       | 隔离目录独立安装，lockfile 未改                                                          |
| 聚焦回归                    | 4 个 staff-identity 相关测试文件                           | **PASS**       | `35 passed / 11 skipped`（11 skipped 为无 `TEST_DATABASE_URL` 的真实 PostgreSQL 子套件） |
| Integration 全量            | `pnpm --filter @ai-clinic/integration test`                | **PASS**       | `205 passed / 14 skipped` 文件；`1434 passed / 36 skipped` 用例                          |
| typecheck / build           | `tsc --noEmit`、`tsc -p tsconfig.json`                     | **PASS**       | 退出码 0                                                                                 |
| MFA 失败关闭未放宽          | 静态 diff + 策略源码                                       | **PASS**       | 仍拒绝 `mfaVerifiedAt < issuedAt`；等值时间戳由 bearer / cookie-resume / route 回归覆盖  |
| 真实 PostgreSQL             | `TEST_DATABASE_URL` 未设置                                 | **UNVERIFIED** | `describe.skip`；mock SQL 契约不是真库                                                   |
| 部署后浏览器 P0             | 未授权、未执行                                             | **UNVERIFIED** | 临床主机仍运行旧代码                                                                     |

---

## 2. 产品契约静态结论（非本次阻断原因）

路由 `POST /v1/staff-identity/sessions` 使用同一服务器 `issuedAt`：成功 TOTP 后 `mfaVerifiedAt = issuedAt`，并传入 `registerSession`。PostgreSQL adapter 将 `issued_at` 与 `mfa_verified_at` 显式写入 INSERT / `ON CONFLICT` 更新，不再依赖稍后的数据库默认值。`RegisterStaffSessionInput.issuedAt` 现为必填；生产路径仅该路由一处调用。

既有策略比较未改为 `<=`，未绕过 TOTP。等值时间戳接受测试存在；缺 MFA 挑战（`mfaVerifiedAt = null`）仍返回 `MFA_SESSION_CHALLENGE_REQUIRED`。候选不改 live `staff_session` 行，旧 1–2 ms 偏序会话在重新登录前仍应失败关闭。

---

## 3. 一次性返修清单（阻断项）

### P1-1 Prettier：`.agents/work-items/task-requests/ACI-0250.json`

- 触发：隔离目录 `npx prettier --check` 对该新建文件告警。
- 后果：候选集格式门禁失败（与 VR-024902 同一类阻断）。
- 最小修复：仅对该文件执行 `npx prettier --write`，不改 JSON 语义。典型差异是长数组（如第 47 行 `evidence_kinds`）按 printWidth 换行。
- 通过标准：对该文件 `npx prettier --check` 退出码 0。

### P1-2 Prettier：`.agents/work-items/handoffs/HANDOFF-INDEX.md`

- 触发：本提交修改了该索引，隔离 `npx prettier --check` 失败。父提交上该文件同样无法通过 Prettier；因本 SHA 包含其 diff，必须一并格式化。
- 后果：同上，格式门禁失败。
- 最小修复：仅对该文件执行 `npx prettier --write`。预期主要是超宽 Markdown 表格按 Prettier 默认 printWidth 折行；不得改各工单状态语义。
- 通过标准：对该文件 `npx prettier --check` 退出码 0。

禁止事项：不得放宽 `mfaVerifiedAt < issuedAt`；不得改 live session 行；不得 push / deploy；不得把 mock 测试升级为 `INTEGRATION-VERIFIED`。

---

## 4. 返修后独立复验命令

实施者 `codex@host` 在修复后生成**新的**本地 candidate SHA（禁止 push），由非实施者在新隔离目录对**新 SHA** 复验：

```powershell
npx prettier --write .agents/work-items/task-requests/ACI-0250.json .agents/work-items/handoffs/HANDOFF-INDEX.md
npx prettier --check .agents/work-items/task-requests/ACI-0250.json .agents/work-items/handoffs/HANDOFF-INDEX.md
git diff --check HEAD
```

复验通过标准：上述 Prettier 与 `git diff --check` 退出码 0；既有 MFA 策略比较未被改动。

---

## 5. 未验证边界与剩余风险

1. 真实 PostgreSQL 子套件未跑（无 Docker / `TEST_DATABASE_URL`）。
2. 候选未部署；临床主机仍为旧时间戳行为。
3. 登录后 P0 真实浏览器走查未完成。
4. `GO_LIVE_WITHHELD`；不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
5. 实施者不得自我最终验收。

工单保持 `AWAITING_VALIDATION`。未 merge、未 push、未 deploy。
