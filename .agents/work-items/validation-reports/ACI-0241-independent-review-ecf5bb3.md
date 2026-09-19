# ACI-0241 R1 候选 run/audit 持久回执与并发独立复核报告（exact SHA ecf5bb3）

- 复核身份：`antigravity@host`（工单指定独立复核人，非实施者 `cursor@host`）；2026-09-19，Asia/Shanghai。
- 候选分支与提交：
  - 候选代码 SHA：`2686314e62623938b91837236c556083b99c6dac`
  - 治理冻结 tip：`ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`（直接父提交为 `2686314`）
  - 业务基线 Parent SHA：`c76dab5eced8eec12a2bd190667f91830017b9c7`（即 ACI-0240 验证通过 tip）
  - 隔离目录：`C:/Temp/clinic-aci0241-r1`，detached 检出 exact SHA `ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`。
- 变更范围一致性：
  - 实施提交 `c76dab5..2686314` 涉及 23 个文件，与 AgentOutput `changed_paths` **100% 吻合**。
  - `git diff --check c76dab5..ecf5bb3` 无冲突标记，无格式及空白行警告。
  - 全量 31 个格式化受支持文件 `prettier --check` 全部通过。
- 裁决结论：**PASS / VALIDATED_CANDIDATE**。
  - 证据等级：**`INTEGRATION-VERIFIED`（仅针对 Postgres 持久化与重启恢复）**，其余领域/路由/组件为 **`TESTED`**。
  - 缺口与保留项：真实 Medplum/FHIR 与浏览器 E2E 确认记录为 **`NOT_TESTED`**；知识库 ingest / batch-publish 原键重放保持 **`BLOCKED`**；不是 `PRODUCTION-READY`；不是 `K1`。
  - 严禁自行 merge/push/deploy；实施者未自签。移交项目所有者人类门禁（`project_owner@ai-clinic-os`）。

---

## 1. 核心业务与架构契约审查核验

| #   | 核心契约与规则要求                   | 独立复验取证与断言核对                                                                                                                                                                                                                                                                                                                                                | 裁决 |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | 加法迁移 0060 与多租户隔离           | **PASS**。加法迁移 `0060_medication_candidate_run_audit_receipt.sql` 新建 `medication_candidate_run`、`medication_candidate_audit` 与 `medication_candidate_apply_receipt` 三张表。所有表均带 `tenant_id` 与 `clinic_id`；回执表复合主键 `(tenant_id, clinic_id, actor_id, idempotency_key)` 强制作用域约束；包含清晰的回滚 DROP 语句；未改动既有表结构。             |
| 2   | DATABASE_URL 接线与生产 Fail-Closed  | **PASS**。`services/integration/src/server.ts` 在检测到 `environment.DATABASE_URL` 时实例化 `PostgresMedicationCandidateStore`；若缺失数据库，`medicationCandidateStore` 保持 `undefined`，相关路由通过 `requireConfigured` 明确抛出 503 `L4_MEDICATION_CANDIDATE_RUN_UNCONFIGURED` 或 `L4_MEDICATION_CANDIDATE_APPLY_UNCONFIGURED`，杜绝生产路径静默回退至内存仓储。 |
| 3   | Apply 幂等重放与 409 载荷冲突        | **PASS**。`decideMedicationCandidateApplyReceipt` 严格比对操作键与 `payloadHash`（涵盖 encounterId、candidateId 与 expectedVersion）。同键同载荷返回 200 并复用既有草稿与回执；同键不同载荷抛出 409 `MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT` 并拒绝重复写入。                                                                                                |
| 4   | OUTCOME_UNKNOWN 锁闭原键与禁止盲重试 | **PASS**。事务 COMMIT 未知异常（`SqlTransactionCommitUnknownError`）触发 `recordUnknown`，状态记录为 `OUTCOME_UNKNOWN`。后续同键请求返回 503 `MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN`，提示医生按原操作键对账，严禁换新键重试。前端写门禁锁定本接诊，禁用写入动作。                                                                                               |
| 5   | expectedVersion 客户端携带与原子 CAS | **PASS**。apply 请求体强制要求 `expectedVersion`（无草稿时为 0）。`saveDraftWith` 执行 `UPDATE prescription_draft ... WHERE ... AND version = $casVersion`。并发修改导致版本不一致时，更新行数为 0 并抛出 409 `PRESCRIPTION_VERSION_CONFLICT`，防止静默覆盖他人草稿。                                                                                                 |
| 6   | 草稿修改、审计写入与回执同事务提交   | **PASS**。`commitApply` 将草稿 `saveDraftWith`、`medication_candidate_audit` 插入和 `medication_candidate_apply_receipt` 插入收敛至同一个数据库事务（`this.database.transaction`）。测试用例模拟审计失败时，草稿更新完全回滚，`prescription_draft` 零残留。                                                                                                           |
| 7   | Doctor Web 前端保护与只读对账        | **PASS**。`MedicationCandidatesPanel` 在点选前读取草稿当前 version 并传入 `expectedVersion`；当写门禁处于锁定（in-flight 或 unverifiable）时，面板展示纸质连续性提示与不可逆恢复声明，提供只读重新核对原操作按钮，并将开方与点选按钮彻底置灰。                                                                                                                        |
| 8   | 知识库导入与发布回执显式声明         | **PASS**。`aci0241-knowledge-receipt-coverage.test.ts` 确认既有知识库 Ingest、Review 和 Release 的 `OUTCOME_UNKNOWN` 契约未被破坏，且将西药 Ingest 与批量 Publish 原键重放显式标记为 `BLOCKED`，未假装已完整实现。                                                                                                                                                    |

---

## 2. 独立执行验证命令与结果

所有命令均在隔离工作树 `C:/Temp/clinic-aci0241-r1`（exact SHA `ecf5bb3`）独立执行：

1. **Integration 候选及回执定向测试**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run src/domain/medication-candidate-apply.test.ts src/routes/medication-candidates.test.ts src/testing/aci0241-knowledge-receipt-coverage.test.ts`
   - 结果：**PASS**（3 files, 28 passed）。
2. **知识库回归套件**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run src/domain/knowledge-western-official-import-entry.test.ts src/domain/knowledge-review.test.ts src/database/stage-western-knowledge.test.ts src/routes/knowledge-releases.test.ts`
   - 结果：**PASS**（4 files, 34 passed）。
3. **Doctor Web 前端组件与写门禁测试**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run src/api/clinic-api.test.ts src/workspace/MedicationCandidatesPanel.test.tsx src/api/encounter-draft-write-gate.test.ts`
   - 结果：**PASS**（3 files, 31 passed）。
4. **前后端 TypeScript 严格类型检查**：
   - `services/integration`: `node ./node_modules/typescript/bin/tsc --noEmit` -> **PASS**
   - `apps/doctor-web`: `node ./node_modules/typescript/bin/tsc --noEmit` -> **PASS**
5. **代码规范与格式检查**：
   - ESLint（18 个变更 TS/TSX 文件）：**PASS**（0 error, 0 warning）。
   - Prettier（31 个变更文件）：**PASS**（`All matched files use Prettier code style!`）。
6. **隔离环境 Host Postgres 17 容器迁移与重启实验室**：
   - 命令：`node scripts/migration-lab/run-aci0241-host-postgres.mjs`
   - 过程：拉起临时 Postgres 17 容器，全量执行 0001～0060 数据库迁移，执行 `aci0241-postgres-persist.test.ts`，验证服务重启后候选恢复、审计失败回滚以及 OUTCOME_UNKNOWN 持久化，验证容器销毁无残留。
   - 结果：**PASS**（`{"workItemId":"ACI-0241","status":"PASS","evidenceLevel":"ISOLATED_POSTGRES","cleanupVerified":true}`）。
7. **治理与工作项四检**：
   - `node .agents/scripts/check-work-items.mjs` -> **PASS** (`CONSTRUCTION_WORK_ITEMS=PASS`)
   - `node .agents/scripts/check-handoffs.mjs` -> **PASS** (`HANDOFF_CONTINUITY=PASS`, 114 tasks)
   - `node .agents/scripts/check-governance.mjs` -> **PASS** (`AGENT_GOVERNANCE_CONSTRUCTION=PASS`)
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs` -> **PASS** (`SENSITIVE_LOG_SCAN=PASS`)

---

## 3. 证据等级与未验证边界（不假装全绿）

- **证据等级认定**：
  - Postgres 持久化与重启恢复：**`INTEGRATION-VERIFIED`**。
  - 路由、领域与前端组件：**`TESTED`**。
- **客观未测项与阻断项**：
  - **真实外部集成（NOT_TESTED）**：真实 Medplum 服务与物理患者档案未接入。
  - **真实端到端（NOT_TESTED）**：真实多端浏览器 Playwright E2E 未测试。
  - **知识库原键重放（BLOCKED）**：西药 Ingest 与批量 Publish 的原操作键重放仍保持阻断。
  - **前置工单门禁（PENDING）**：ACI-0239 仍待 AP-023901，ACI-0240 仍待 AP-024001。
  - **生产就绪度**：`productionReady: false`，非 K1 生产许可说明书发布。

---

## 4. 结论与移交

- 裁决：**PASS / VALIDATED_CANDIDATE**
- 报告 ID：`VR-024101`
- 移交主体：项目所有者 `project_owner@ai-clinic-os`（人类门禁）。
- 约束提醒：未获项目所有者最终验收（AP-024101）前，严格禁止合入 main、推送到远程仓库或执行生产部署。
