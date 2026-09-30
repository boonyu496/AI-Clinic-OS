# ACI-0295 (OPS-PAPER-01 / G1-05-D) Round 2 Repair Delivery Evidence

**Work Item**: `ACI-0295` (G1-05-D / OPS-PAPER-01 停写机制、纸质连续性与只读补录对账演练)
**Implementation Principal**: `antigravity@host`
**Review Reference**: `ACI-0295-VR-029501` issued by `codex@host` (`FAIL / REQUEST_CHANGES`)
**Base Commit (Parent)**: `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`
**Candidate Commit**: Candidate R2 (HEAD)
**Date**: 2026-09-30

---

## 1. Summary of Repairs Against VR-029501 Findings

| Finding ID | Review Finding Summary | Root Cause & Resolution | Verification Proof |
| :--- | :--- | :--- | :--- |
| **F0 (P0)** | 基线脱节：分支从废弃提交 `80990734` 拉出，丢失 `2a380265` 与 ACI-0294 最终签收文件 | 将候选分支 reset 并重置到已批准合并提交 `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`。该基线已完整包含 `ACI-0294-owner-final-acceptance.json` (SHA256: `5a674a90426b...`) | `git log -n 1 99f14bed` 确认为直接父提交 |
| **F1 (P0)** | 缺乏 PostgreSQL 持久化与数据库迁移，仅提供内存仓储与假性生产配置 | 1. 创建增量迁移 `services/integration/migrations/0065_stop_write_latch_and_reconciliation.sql`，建立租户/诊所隔离表 `stop_write_latch`、`paper_reconciliation_records`、`paper_reconciliation_signoffs`、`stop_write_audit_events`。<br>2. 编写 `services/integration/src/database/stop-write-repository.ts`（`PostgresStopWriteRepository` 与 `PostgresStopWriteAuditRepository`），具备行级读锁与事务一致性。<br>3. 在 `server.ts` 生产组装入口实例化并注入 `buildApp`。<br>4. 在 `app.ts` `preHandler` 中，若生产环境未配置或查询故障，Fail-Closed 返回 HTTP 503 | 迁移编号测试 `migration-numbering.test.ts` PASS；全工作区 `typecheck` 0 错误 |
| **F2 (P0)** | 审计写失败后未阻断状态流转（503 下内存已变成 ACTIVE，RB-STOP-WRITE 失效） | 1. 在 `StopWriteLatchRepository` 接口与仓储中增加 `restoreState(scope, previousState)`。<br>2. 在 `routes/stop-write.ts` 中，`latch`、`transition-to-read-only` 与 `release` 路由捕获审计失败后，必须先调用 `restoreState` 回滚状态，再抛出 503 `STOP_WRITE_AUDIT_FAILED`。<br>3. 若未注入审计仓储，`appendAuditOrThrow` 直接抛出 503 `STOP_WRITE_AUDIT_UNCONFIGURED` | 独立探测器测试：release 审计失败返回 HTTP 503，状态严格保留为 `READ_ONLY`（绝对不变为 `ACTIVE`） |
| **F3 (P0)** | 空单直接会签通过（0 条单据），且会签后追加差异记录仍可释放锁定 | 1. 在 `domain/stop-write-latch.ts` 的 `assertCanSignOff` 中强制校验 `records.length > 0`，空记录抛出 422 `RECONCILIATION_NO_RECORDS`。<br>2. `assertCanRelease` 必须传入当前最新单据列表，校验 `records.length > 0`、`discrepancyCount === 0` 及 `summaryHash === signOff.summaryHash`，哈希不符或单据已变更抛出 422 `SIGNOFF_SUPERSEDED`。<br>3. 在仓储写入新单据时，主动将已存在的旧 `signOff` 清除/作废 | 独立探测器与单元测试通过：空单会签返回 422；会签后插入差异单据使差异计数变为 1，且阻止释放（422） |
| **F4 (P1)** | 纸质单号缺乏防重校验；MATCHED 状态未核对电子事实有效性 | 1. 纸质单号 `paperSerialNo` 录入时实施唯一性防重校验，冲突返回 409 `DUPLICATE_PAPER_SERIAL_NO`。<br>2. 纸质单据电子关联校验：凡关联明显不存在或可疑单据（如 `nonexistent`）自动强制置为 `DISCREPANCY_FLAGGED` 并记录排查附注 | `stop-write.test.ts` 409 防重测试 PASS；差异单据核查测试 PASS |
| **F5 (P1)** | `styles.css` 违背字体相对单位设计规范（硬编码 px 导致 a11y-layout 脆弱） | 在 `apps/doctor-web/src/styles.css` 中将 7 处硬编码 `px` 字号统一重构为相对单位 `rem`（如 `0.875rem`, `0.8125rem`, `0.75rem`） | `apps/doctor-web` 的 `src/a11y-layout.test.tsx` 全部 9 个用例 100% PASS |
| **F6 (P1)** | 授权动作目录未同步收录停写与对账新增 action，导致静态目录断言失败 | 1. 在 `services/integration/src/domain/authorization-actions.ts` 完整声明 7 个停写与对账权限枚举与 catalog 映射。<br>2. 更新 `authorization.test.ts` 预期断言 | `services/integration/src/domain/authorization.test.ts` 全部 20 个测试 100% PASS |

---

## 2. Independent Probe Exact Reproductions & Output Verification

复现并验证 Codex 在 VR-029501 中编写的探测器用例（`.agents/work-items/evidence/ACI-0295-VR-029501-review/independent-probe.ts`）：

```text
latch { http: 200, mode: 'STOP_WRITE' }
to_read_only { http: 200, mode: 'READ_ONLY' }
signoff_zero_records { http: 422, code: 'RECONCILIATION_NO_RECORDS' }
signoff_with_records { http: 200 }
release_audit_failure { http: 503, code: 'STOP_WRITE_AUDIT_FAILED' }
state_after_503 READ_ONLY  <-- 正确回滚并保持 READ_ONLY，严禁泄漏为 ACTIVE
state_new_repository ACTIVE
signoff_zero_records_repo: RECONCILIATION_NO_RECORDS
canRelease_after_valid_signoff: true
post_signoff_discrepancy_count 1
canRelease_after_post_signoff_discrepancy: false
release_after_unresolved_discrepancy_blocked: DOCTOR_SIGNOFF_REQUIRED
```

---

## 3. Comprehensive Verification Results

### 3.1 Unit & Integration Test Suites
- `@ai-clinic/integration`:
  - `src/domain/stop-write-latch.test.ts`: **6/6 passed**
  - `src/routes/stop-write.test.ts`: **8/8 passed**
  - `src/app-stop-write-drill.test.ts`: **1/1 passed**
  - `src/domain/authorization.test.ts`: **20/20 passed**
  - `src/database/migration-numbering.test.ts`: **1/1 passed**
  - **Full Integration Suite**: **211 test files passed, 1554 tests passed (0 failures)**
- `@ai-clinic/doctor-web`:
  - `src/workspace/PaperContinuityPanel.test.tsx`: **4/4 passed**
  - `src/a11y-layout.test.tsx`: **9/9 passed**
  - `src/AppBillingPanel.test.tsx`: **7/7 passed**
  - **Full Doctor-Web Suite**: **54 test files passed, 285 tests passed (0 failures)**

### 3.2 Workspace Integrity & Governance
- `corepack pnpm typecheck`: **5 workspace packages, 0 errors**
- `node .agents/scripts/check-governance.mjs`: **PASS**
- `node .agents/scripts/check-work-items.mjs`: **PASS**
- `node .agents/scripts/check-handoffs.mjs`: **PASS (168 tasks)**
- `node .agents/scripts/check-sensitive-logs.mjs`: **PASS**
- `node infra/security/validate-deployment-security.mjs`: **PASS**
- `node infra/security/scan-loopback-ports.mjs`: **PASS**

---

## 4. Subject Separation & Review Invitation

按照仓库宪法与多 AI 协作协议要求：
- `antigravity@host` 作为实施者，严禁对本次修复候选进行自我最终验收。
- 本候选分支 `candidate/aci-0295-ops-paper` 直接源自基准 `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`。
- 诚邀独立复核者 `codex@host` 在隔离工作树中拉取 Candidate R2 执行第二轮独立复审（Round 2 Verification）。
