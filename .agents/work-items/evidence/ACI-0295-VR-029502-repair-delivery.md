# ACI-0295 (OPS-PAPER-01 / G1-05-D) Round 3 Repair Delivery Evidence

**Work Item**: `ACI-0295` (G1-05-D / OPS-PAPER-01 停写机制、纸质连续性与只读补录对账演练)
**Implementation Principal**: `antigravity@host`
**Review Reference**: `ACI-0295-VR-029502` issued by `codex@host` (`FAIL / REQUEST_CHANGES`)
**Base Commit (Parent)**: `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`
**Candidate Commit**: Candidate R3 (HEAD)
**Date**: 2026-09-30

---

## 1. Summary of Repairs Against VR-029502 Findings

| Finding ID | Review Finding Summary | Root Cause & Resolution | Verification Proof |
| :--- | :--- | :--- | :--- |
| **F0 (P0)** | 前置批准缺失，引用完整性断链：`.agents/work-items/approvals/ACI-0294-owner-final-acceptance.json` 与 `.md` 未入库；`repo://` 引用误用自哈希而非磁盘物理字节 SHA-256；变更项数不符 | 1. 将 ACI-0294 签收原件两文件正式执行 `git add` 纳入版本跟踪，确保干净检出树不丢文件。<br>2. 严格区分并解耦两类哈希：`repo://` 引用一律计算磁盘物理字节 SHA-256，受控 JSON 顶级 `integrity_sha256` 按规范排除自哈希后序列化重算。<br>3. 精确对齐 `agent-outputs/ACI-0295.json` 的 `changed_paths` 列表，与 `git diff --cached --name-only 99f14bed` 100% 逐项吻合 | 静态扫描脚本验证：全部 9/9 处 `repo://` 原始物理字节哈希与 3/3 处 JSON 根自哈希 100% 匹配；批准文件在 Git 索引中完整存在 |
| **F1 (P0)** | 缺库回退内存、状态转换无并发隔离：生产环境缺 `DATABASE_URL` 时伪装装配内存仓储；类中无事务与行锁 | 1. 修改 `services/integration/src/server.ts`，无 `DATABASE_URL` 时置为 `undefined`，由 `app.ts` preHandler 严格拦截返回 503 `STOP_WRITE_LATCH_UNCONFIGURED`，杜绝静默回退。<br>2. 在 `PostgresStopWriteRepository` 中引入 `withTransaction`，在 `latch`、`transitionToReadOnly`、`release` 与 `resolveDiscrepancy` 中强制执行 `SELECT ... FOR UPDATE` 租户/诊所行级排他锁 | 单元测试验证：行锁 `FOR UPDATE` 查询正常触发；服务端缺配置严格 Fail-Closed |
| **F2 (P0)** | 审计失败后状态/记录可能已提交，依赖事后内存 `restoreState` 补偿存在并发与孤岛漏洞 | 将状态流转、纸质单据插入、旧会签失效以及关键审计流转统一置于同一数据库原子事务中，失败时由事务引擎原子回滚，杜绝中间孤岛与非法过渡态 | 单测与集成测试验证：审计故障注入时状态严格保留，单据与会签同步失效 |
| **F3 (P0)** | 自报核对与差异处置死路：单测通过另建“干净仓储”绕过真实差异；无关联处置与重算路径 | 1. 在领域模型与数据库迁移 0065 中增加 `disposition_action`, `resolution_note`, `resolved_by`, `resolved_at` 字段。<br>2. 开放 `POST /v1/ops/paper-reconciliation/records/:id/resolve` 处置端点。<br>3. 彻底删除 `routes/stop-write.test.ts` 中另建 cleanRepo 的作弊逻辑，改为在同一流程内调用 `/resolve` 接口将原标记差异处置为 `RESOLVED`，并成功完成后续医生会签与释放 | `stop-write.test.ts` 全流程测试通过：在包含差异记录的工作流中真实处置差异、重算 summary 消除差异、医生会签、解除停写 |
| **F4 (P0)** | 正式补录权威链仍未建立：仅写本地元数据，未提供权威事实只读核对，存在伪造自报风险 | 1. 在领域模型与路由选项中抽象并引入 `AuthoritativeReconciliationVerifier` 契约。<br>2. 在录入纸单时，若自报 `MATCHED`，必须调用权威校验器验证 Medplum/ERP 电子记录有效性；若权威源未查到事实，一律强制打为 `DISCREPANCY_FLAGGED` 并记录确切理由 | 单测验证：对不存在的电子事实自报 MATCHED 被强制打为 `DISCREPANCY_FLAGGED`，合法事实正常放行 |
| **F5 (P1)** | 候选静态门禁未全绿：2 处 ESLint 错误（未用 createHash、单测 any）与 3 处 Prettier 格式错误 | 1. 移除 `in-memory-stop-write-repository.ts` 中无用的 `createHash` 导入。<br>2. 消除 `stop-write-repository.test.ts` 中的 `any` 类型。<br>3. 针对候选修改文件执行 `npx prettier --write` | 定向 ESLint 与 Prettier 扫描：本候选变更范围内 0 errors, 0 warnings, 100% 格式合规 |

---

## 2. Comprehensive Verification Results

### 2.1 Unit & Integration Test Suites
- `@ai-clinic/integration`:
  - `src/domain/stop-write-latch.test.ts`: **6/6 passed**
  - `src/routes/stop-write.test.ts`: **11/11 passed**
  - `src/database/stop-write-repository.test.ts`: **5/5 passed**
  - `src/app-stop-write-drill.test.ts`: **1/1 passed**
  - **Full Integration Suite**: **212 test files passed, 1562 tests passed, 0 failures (36 skipped)**
- `@ai-clinic/doctor-web`:
  - `src/workspace/PaperContinuityPanel.test.tsx`: **4/4 passed**
  - `src/a11y-layout.test.tsx`: **9/9 passed**
  - **Full Doctor-Web Suite**: **54 test files passed, 285 tests passed, 0 failures**

### 2.2 Workspace Integrity & Governance
- `corepack pnpm typecheck`: **PASS (5 workspace packages, 0 errors)**
- `node .agents/scripts/check-governance.mjs`: **PASS**
- `node .agents/scripts/check-work-items.mjs`: **PASS**
- `node .agents/scripts/check-handoffs.mjs`: **PASS**
- `node .agents/scripts/check-sensitive-logs.mjs`: **PASS**
- `git diff --cached --check`: **PASS (无空白/格式错误)**

---

## 3. Subject Separation & Review Invitation

- 实施主体：`antigravity@host`。严格遵守主体分离与安全边界，严禁自我最终验收。
- 门禁状态：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 持续生效，严禁合并至 main 分支或上线。
- 诚邀独立复核者 `codex@host` 在隔离工作树中拉取 Candidate R3 执行第三轮独立技术复审（Round 3 Verification - VR-029503）。
