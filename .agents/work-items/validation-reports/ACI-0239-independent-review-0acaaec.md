# ACI-0239 V1 0059 真库与合成说明书纵向验证独立复核报告（exact SHA 0acaaec）

- 复核身份：`antigravity@host`（独立复核人，非实施者 `cursor@host`）；2026-09-19，Asia/Shanghai。
- 候选分支与提交：
  - 候选代码 SHA：`5688c92127ff9c72fa060779514592a8bd70f449`
  - 治理冻结 tip：`0acaaec3abe4e0ecd33aef0f71b1776245e0103b`（父提交为 `5688c92`）
  - 业务基线 Parent SHA：`30c358a55b085ab21123096fe512a3ef789461a7`
  - 隔离目录：`C:/Temp/clinic-aci0239-v1`，detached 检出 exact SHA `0acaaec3abe4e0ecd33aef0f71b1776245e0103b`。
- 变更范围一致性：
  - `git diff --name-only 30c358a55b085ab21123096fe512a3ef789461a7..0acaaec3abe4e0ecd33aef0f71b1776245e0103b` 共 17 个文件，与 AgentOutput `changed_paths` 100% 吻合。
  - `git diff --check` 无冲突标记与空白行问题（除 31 计划文末空行外）。
- 裁决结论：**PASS / VALIDATED_CANDIDATE**。
  - 证据上限：**`INTEGRATION-VERIFIED`（隔离临时 Postgres 17 容器）**。
  - 缺口与未测项：R1 内存候选 run/audit 仍为 **`BLOCKED`**；浏览器 E2E 仍为 **`NOT_TESTED`**；非 K1 真实说明书发布；不是 `PRODUCTION-READY`。
  - 严禁自行 merge/push/deploy；实施者未自签。移交项目所有者人类门禁（`project_owner@ai-clinic-os`）。

---

## 1. R2 返修项逐项复验

| 项  | 要求（前序 R2 报告）                                                                                                                     | 本次独立复验结果                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 跨诊所真库断言强化：另一诊所先置为 APPROVED + ACTIVE，确认那边可读，再断言本诊所为 null                                                  | **PASS**。在 `knowledge-drug-instruction-postgres.test.ts` 中调用 `publishApprovedInstruction` 将 `otherClinicId` 发布为 `APPROVED` + `ACTIVE`，断言 `otherActive?.reviewStatus === "APPROVED"` 且所属诊所正确，随后断言当前诊所 `findActiveDrugInstruction` 返回 `null`。                                                                                                                                                                                         |
| 2   | 容器清理 fail-closed：`docker rm -f` 后 inspect；migration-lab 在 down 后检查残留容器；失败则非 0 退出                                   | **PASS**。`run-aci0239-host-postgres.mjs` 中 `destroyLabContainer` 执行 `docker rm -f` 后调用 `docker inspect`，若仍存在抛出 `ACI0239_CLEANUP_FAILED` 并返回非 0；`run-migration-lab.mjs` 在 `compose down` 后检查 `compose ps -a -q`，残留容器即抛出错误。两项脚本实跑均输出 `cleanupVerified: true`，且外部 `docker ps -a` 确认无残留容器。                                                                                                                      |
| 3   | 同一隔离 Postgres 上补齐 HTTP 全链：导入保持 DRAFT → 护士审核 403 → 未发布 apply 409 → 医师审核并发布 → L4 apply 写入 prescription_draft | **PASS**。在 `src/testing/aci0239-postgres-vertical.test.ts` 中通过真实 Fastify 注入：导入说明书保持 DRAFT；护士角色审核返回 403；未发布状态生成候选返回 `instructionStatus: NOT_ESTABLISHED`，apply 返回 409 且数据库无草稿；医师审核并激活 release 后生成候选返回 `CONFIRMED`，apply 返回 200，Postgres `prescription_draft` 表成功持久化剂量（500mg/oral/tid/5天）；换用新内存 run 仓储再次 apply 返回 404 `MEDICATION_CANDIDATE_NOT_FOUND`，准确反映 R1 缺口。 |
| 4   | 候选 SHA 固化与治理闭环                                                                                                                  | **PASS**。实施提交为 `5688c92127ff9c72fa060779514592a8bd70f449`，治理 tip 为 `0acaaec3abe4e0ecd33aef0f71b1776245e0103b`，基线为 `30c358a`。所有工单与引用均指向该节点，脱离共享未提交脏树。                                                                                                                                                                                                                                                                        |

---

## 2. 独立执行验证命令与结果

所有命令均在隔离目录 `C:/Temp/clinic-aci0239-v1`（detached HEAD `0acaaec`）独立执行，环境：Node `v22.14.0`、Corepack pnpm `11.16.0`、Docker `29.5.3`。

1. **迁移实验室全链验证**：
   - 命令：`node scripts/migration-lab/run-migration-lab.mjs`
   - 结果：**PASS**（54 项迁移两次幂等重放通过，0059 `knowledge_reference_drug_instruction` 表与唯一约束验证通过，故意的除零失败事务回滚验证通过，篡改检验和防篡改失败关闭验证通过，`cleanupVerified: true`）。
2. **物理 Postgres 17 说明书与处方草稿全链验证**：
   - 命令：`node scripts/migration-lab/run-aci0239-host-postgres.mjs`
   - 结果：**PASS**（临时容器 `aci0239-pg-4147a3d8ba`，完整 0001-0059 数据库迁移，`knowledge-drug-instruction-postgres.test.ts` 4 项测试全部 PASS，`aci0239-postgres-vertical.test.ts` 2 项端到端全链测试全部 PASS，容器清理通过 `docker inspect` 核验无残留，`cleanupVerified: true`）。
3. **单元与领域模拟回归**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/medication-candidates.test.ts src/routes/knowledge-drug-instructions.test.ts src/domain/knowledge-drug-instruction.test.ts src/database/knowledge-reference-catalog-repository.test.ts`
   - 结果：**PASS**（4 files, 47 passed）。
4. **类型检查**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit`
   - 结果：**PASS**（exit code 0，无类型错误）。
5. **代码规范与格式检查**：
   - ESLint：`corepack pnpm exec eslint services/integration/src/database/knowledge-drug-instruction-postgres.test.ts services/integration/src/testing/aci0239-postgres-vertical.test.ts scripts/migration-lab/run-aci0239-host-postgres.mjs` -> **PASS**。
   - Prettier：`corepack pnpm exec prettier --check services/integration/src/database/knowledge-drug-instruction-postgres.test.ts services/integration/src/testing/aci0239-postgres-vertical.test.ts scripts/migration-lab/run-aci0239-host-postgres.mjs` -> **PASS**。
6. **治理与工作项四检**：
   - `node .agents/scripts/check-work-items.mjs` -> **PASS** (`CONSTRUCTION_WORK_ITEMS=PASS`)
   - `node .agents/scripts/check-handoffs.mjs` -> **PASS** (`HANDOFF_CONTINUITY=PASS`, 112 tasks)
   - `node .agents/scripts/check-governance.mjs` -> **PASS** (`AGENT_GOVERNANCE_CONSTRUCTION=PASS`)
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs` -> **PASS** (`SENSITIVE_LOG_SCAN=PASS`)

---

## 3. 证据等级与未验证边界

- **已达到证据等级**：`INTEGRATION-VERIFIED`（在物理隔离的 Docker PostgreSQL 17 容器上完成 0059 迁移与全链 HTTP+仓储验证）。
- **已记录缺口（不伪造全绿）**：
  - **R1 缺口（BLOCKED）**：生产接线依然为内存版 candidate run/audit 仓储（`InMemoryMedicationCandidateRunRepository`、`InMemoryMedicationCandidateAuditRepository`）。服务重启后历史候选 run 丢失，apply 将返回 404 `MEDICATION_CANDIDATE_NOT_FOUND`。持久化及重启恢复未达到 `INTEGRATION-VERIFIED`。
  - **浏览器 E2E 缺口（NOT_TESTED）**：未在真实浏览器中运行 Playwright 流程（工单 allowed_paths 排除 `apps/doctor-web`），不得宣称 `E2E-VERIFIED`。
  - **知识事实性质**：测试用例采用合成说明书与合成夹具，不属于 K1 正式许可说明书发布。
  - **不可用于生产**：`productionReady: false`。

---

## 4. 结论与移交

- 判定：**PASS / VALIDATED_CANDIDATE**。
- 移交主体：`project_owner@ai-clinic-os`（人类门禁）。
- 约束提醒：未获项目所有者最终验收与书面授权前，严禁将代码合入 `main`、严禁推送到远程仓库、严禁部署。
