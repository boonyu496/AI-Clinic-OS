# Validation Report — ACI-0235 (VR-023503)

## 元数据

- 报告编号：VR-023503
- 工单编号：ACI-0235
- 任务标题：Phase 4 WP-4.2 诊所自有方剂录入软件切片
- 风险等级：HIGH
- 实施主体：cursor@host
- 验证主体：antigravity@host
- 审批主体：project_owner@ai-clinic-os
- 验证模式：MIXED
- 验证裁决：**PASS**
- 评审对象：代码 SHA `c75980dda7839bd5c4a68b367857bdc431fcd36b`（治理 tip `c1df216a216476287c2c248f73dbe653b90b3603`，基线 `6239eac309b4c6d606f96eda8e86bfaf6bfc4902`）
- 证据上限：**TESTED**。真实 PostgreSQL 并发交错仍为 **UNVERIFIED**（无 TEST_DATABASE_URL），不是 INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY。

## 一、冻结点与工作树基线核验

- 隔离工作树：`D:\chengxu\clinic-os-phase4-wp42`，分支 `candidate/clinic-phase4-wp42`，工作树干净。
- `git diff --check 6239eac..HEAD`：PASS，无多余空白、冲突标记或格式错误。
- 变更文件数：47/47，与 `AgentOutput` 差集为 0，且全部落在工单 `allowed_paths` 范围内。

## 二、二次复核三大阻断负例（P1-1、P1-2、P1-3）核验

### P1-1 改绑 releaseId

- 规则：同一 auditId、同一内容哈希、不同 releaseId 在意图登记、回执和重放都按三元组比对；改绑稳定 409 `KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT`，不新写、不追加失败审计；releaseId 不进入内容 SHA。
- 实现：`sameClinicFormulaOperationKey` 校验 `(auditId, releaseId, payloadHash)`，`clinicAuthoredFormulaPayloadHash` 计算内容哈希时不包含 `releaseId`。同键不同 releaseId 抛出 `ClinicFormulaIdempotencyConflictDomainError`（409）。
- 测试：`routes/knowledge-clinic-formulas.test.ts` 中 `it("rejects rebinding the same auditId and payload to a different releaseId")` 验证 409、无新增 release、无新增成功或失败审计。
- 结论：**PASS**。

### P1-2 预读后同码歧义

- 规则：方剂保存事务内重查组成编码的全部 ACTIVE+APPROVED 身份；饮片审核/发布与方剂保存共用 `knowledge_clinic_catalog_lock`。歧义时回滚方剂和成功审计，返回 409 `KNOWLEDGE_AMBIGUOUS_IDENTITY`。
- 实现：新增迁移 `0057_knowledge_clinic_formula_catalog_lock.sql`，建立 `knowledge_clinic_catalog_lock`。饮片审核、激活、撤销与方剂保存统一在事务内对 `(tenant_id, clinic_id)` 执行 `FOR UPDATE` 排他锁。在事务内全码复核全部有效身份，若存在同码多条不等价饮片，抛出 409 `KNOWLEDGE_AMBIGUOUS_IDENTITY`，事务与审计回滚。
- 测试：`routes/knowledge-clinic-formulas.test.ts` 中 `it("rejects a same-code herb published after pre-read and before save")` 拦截验证回滚与 409。
- 结论：**PASS**。

### P1-3 跨医生写闸

- 规则：诊所未决写闸只暴露 intent / `OUTCOME_UNKNOWN`；`SUCCEEDED` 回执仅原操作者可恢复。医生 A 成功后，医生 B 可以继续录入。他人占用时只读等待，不能拿别人的操作键对账。
- 实现：`getClinicFormulaWriteGate` 仅查询活动写意图与 `OUTCOME_UNKNOWN` 回执，不再暴露其他医生的 `SUCCEEDED`。医生 A 成功后写闸为空，医生 B 查询 `pending-write` 返回 `pendingWrite: null`，可立即正常录入方剂。他人未决占用时，界面展示只读等待并提供“刷新诊所写锁”按钮，禁止用本人键核对他人事务。原医生可通过 `POST /operations/{auditId}/reconcile` 恢复并对账为 `CONFIRMED_ABSENT`。
- 测试：后端测试与前端测试（`ClinicFormulaAuthoringPanel.test.tsx` 7 项用例）全数通过。
- 结论：**PASS**。

## 三、实际执行检查命令与结果

1. Integration 定向测试套件：
   `pnpm --filter @ai-clinic/integration test src/routes/knowledge-clinic-formulas.test.ts src/domain/knowledge-clinic-formula.test.ts src/database/knowledge-clinic-formula-persist.test.ts src/database/migration-numbering.test.ts`
   - 结果：4 文件 / 23 PASS / 4 skipped（真库用例跳过）。
2. doctor-web 前端测试套件：
   `pnpm --filter @ai-clinic/doctor-web test src/workspace/ClinicFormulaAuthoringPanel.test.tsx`
   - 结果：1 文件 / 7 PASS。
3. 双端静态类型检查：
   `tsc --noEmit` on integration and doctor-web
   - 结果：0 errors, 全部 PASS。
4. 代码风格与规范：
   TS/TSX 切片 ESLint 0 errors, Prettier check 全部符合规范。
5. 治理四检与敏感日志扫描：
   `check-governance.mjs`: agents=13, schemas=5 PASS
   `check-work-items.mjs`: CONTROLLED_WORK_ITEMS_AND_CI PASS
   `check-handoffs.mjs`: tasks=108 PASS
   `check-sensitive-logs.mjs`: PASS（自检与全量扫描）。

## 四、数据归属、权限与安全边界

- 方剂数据属于 Integration 层的诊所知识参考，保存在 `knowledge_tcm_formula`，绝非 Medplum 的正式患者病历/处方（`MedicationRequest`），亦非 ERPNext 库存账。
- 权限限定在同租户、同诊所范围且具备执业医师资格的 `DOCTOR + PHYSICIAN`。
- 中药规则包 `clinic-p0-tcm-core` 仍为 `UNSIGNED`（未签署），生产仍只加载西药核心包 `clinic.p0.core` v1。
- 证据上限严格为 **TESTED**。真实 PostgreSQL 并发交错测试仍为 **UNVERIFIED**。
