# ACI-0245 X1 非实施者独立复核报告（VR-024501 / exact SHA d3c17c4）

- 复核身份：`antigravity@host`（独立复核人，非实施者主体；2026-09-19，Asia/Shanghai）。
- 复核对象：隔离工作树 `C:/Temp/clinic-aci0245-x1`（分支 `candidate/aci-0245-x1`）。
- 治理 stamp HEAD exact SHA：`d3c17c426474b25b1f626bfb492e9bfb27350066`。
- 返修实施 SHA：`18fa77a676474702a090c1bb30b485356cebd017`。
- 前序失败复核 stamp：`da7b8b925ea3171acf9b197e16aa1a716b62dcf4`（实施 `37a2654`）。
- 业务基线 T1 VALIDATED SHA：`09734bd6ad822f30d0a04888562ae956641f36ac`。
- 裁决：**PASS / VALIDATED_CANDIDATE**。签发 `VR-024501`。
- 严禁边界：未经所有者单独书面授权，**严禁 merge、push、deploy，严禁连跳 P1**。真实 PostgreSQL、真实 Medplum、浏览器 E2E 均为 `NOT_TESTED`；规则包医生会签仍为人类门禁 `BLOCKED`；**绝非 PRODUCTION-READY**。

---

## 1. 前序四项阻断（P1-1 至 P1-4）返修验证

### P1-1 未知在用药/草稿编码分类（PASS）

- 源码审计：`services/integration/src/domain/cross-formulary.ts:133-159`
  - 彻底移除 `void input.westernDrugCodes` 旁路。
  - `classifyPublishedIngredientCode` 计算命中计数 `hitCount = Number(herb) + Number(western) + Number(patent) + Number(formula)`。
  - 空白、空白字符、未知编码（`hitCount === 0`）、跨系统同码歧义（`hitCount > 1`）、中成药/方剂未逐味展开（`patent || formula`），一律结构化返回 `{ ok: false, code: CROSS_FORMULARY_INGREDIENT_UNEXPANDED }`。
  - 只有精确命中已发布西药白名单且不重叠时，才分类为 `WESTERN`；单味饮片分类为 `TCM`。
- 领域与路由联动：未展开成分导致 `background.unexpanded: true`，候选 `selectable: false`，`safety.l4SafetyPassed: false`，安全 findings 返回 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`。

### P1-2 生成路径草稿仓储接线（PASS）

- 源码审计：`services/integration/src/routes/medication-candidates.ts:242-275`
  - `assembleCrossFormularyBackground` 明确定义 `failClosed()` 闭包。
  - 若 `options.prescriptionDraftRepository` 为 undefined / 缺失，立即触发 `failClosed()`，返回 `unexpanded: true`。
  - 若 `findDraft` 抛出异常，`catch` 捕获后立即触发 `failClosed()`。
  - 若读取到的草稿存在 `draft.patientId !== input.patientId || draft.encounterId !== input.encounterId` 跨患者/跨接诊越权，立即触发 `failClosed()`。
  - 仅当可信读取到 `undefined / null`（空草稿）或本接诊有效草稿行时，才进入成分提取。
- 业务韧性：草稿仓储缺失仅导致 L4 跨药种候选结构化弃答不可选，手工开方路径完全不受阻。

### P1-3 inputHash 绑定完整性与独立引擎标识（PASS）

- 源码审计：
  - `services/integration/src/domain/medication-candidates.ts:445-465`：混合弃答项安全标识绑定独立的 `crossFormularyEngineVersion`（`cross-formulary-mix-v1`），不再冒用 `tcmSafetyEngineVersion`。
  - `services/integration/src/domain/medication-candidates.ts:687-735`：`inputHash` 规范化计算显式绑定：
    1. 候选的 `knowledgeDrugType`（如 `TCM_PATENT` 区分）；
    2. 知识来源与版本凭证（`knowledgeReleaseId`, `knowledgeVersion`, `knowledgeContentSha256`）；
    3. 跨药种规则包身份与覆盖状态（`rulePackId`, `rulePackVersion`, `contentHash`, `signed`, `productionPinned`, `coverage`, `hasPairwiseCoverage`）；
    4. 引擎版本列表包含 `[safetyEngineVersion, tcmSafetyEngineVersion, crossFormularyEngineVersion]`。
- 独立探针证明：仅变更 `knowledgeDrugType` 或跨药种包属性，`inputHash` 必然严格变化；完全相同输入确定性重现。

### P1-4 空 pairwise 规则包覆盖声明与加载器防御（PASS）

- 资源文件：`services/integration/resources/safety/clinic-p0-cross-check-v1.json` 将 `coverage.CROSS_FORMULARY_MIX` 纠正为 `"NOT_COVERED"`，内容哈希更新为 `3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8`。
- 加载器防御：`services/integration/src/adapters/safety/clinic-p0-cross-check-rule-pack.ts` 实现 `assertCrossCheckCoverageConsistency`，凡声明 `COVERED` 但 `pairwiseRules` 为空者，强制抛出 `CrossCheckRulePackIntegrityError` 拒绝加载。
- 生产钉扎安全：未会签规则包 `productionPinned: false`、`signed: false`，软件绝对无法生产钉扎。

---

## 2. 安全与架构不变性核验

- **西药核心规则包不变**：已会签 `clinic.p0.core` v1 内容哈希严格保持 `fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b`。西药引擎相互作用（如华法林 + 布洛芬）与整方阻断机制未受任何干扰。
- **草稿不可逆性**：候选 apply 接口仅持久化写入 `prescription_draft`，不调用扣费、不触发发药、不扣减 ERPNext 真实库存。正式处方生成必须由执业医师显式执行 `prescription-sign`。
- **治理与身份边界**：隔离工作树分支为 `candidate/aci-0245-x1`，与共享脏树（`8c277d9`）完全隔离；三权分立严格执行，实施者（`cursor@host`）与独立复核人（`antigravity@host`）分离。

---

## 3. 独立自动化验证记录

所有命令均在隔离工作树 `C:/Temp/clinic-aci0245-x1`（HEAD `d3c17c4`）中独立执行：

1. **X1 领域与路由自动化套件（9 files / 92 tests passed）**：

   ```bash
   node ./node_modules/vitest/vitest.mjs run src/domain/cross-formulary.test.ts src/domain/medication-candidates.test.ts src/domain/clinic-medical-profile.test.ts src/domain/cross-check-rule-pack-cosign.test.ts src/adapters/safety/clinic-p0-cross-check-rule-pack.test.ts src/routes/medication-candidates.test.ts src/routes/clinic-medical-profile.test.ts src/domain/tcm-rule-pack-cosign.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts
   ```

   _结果：PASS（9 files, 92 passed, 2.27s）_

2. **固定临床安全回归套件（4 files / 46 tests passed）**：

   ```bash
   node ./node_modules/vitest/vitest.mjs run src/domain/clinical-safety-regression.suite.test.ts src/domain/prescription-safety.test.ts src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts
   ```

   _结果：PASS（4 files, 46 passed, 532ms）_

3. **TypeScript 严格类型检查**：

   ```bash
   node ./node_modules/typescript/bin/tsc --noEmit
   ```

   _结果：PASS（exit 0，零类型错误）_

4. **代码风格与格式检查**：
   - ESLint（全部 14 个修改 TS 文件）：PASS（0 errors, 0 warnings）
   - Prettier（全部 15 个修改文件）：PASS（All matched files use Prettier code style）
   - Git diff 冲突标记检查：`git diff --check 09734bd..d3c17c4` PASS（clean）

5. **仓库治理四项全检**：
   - `node .agents/scripts/check-governance.mjs`：PASS
   - `node .agents/scripts/check-work-items.mjs`：PASS
   - `node .agents/scripts/check-handoffs.mjs`：PASS
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test ; node .agents/scripts/check-sensitive-logs.mjs`：PASS

6. **独立对抗性探针（11 tests passed）**：
   编写并执行包含 11 项边界断言的独立探针，涵盖空白与未知编码拦截、双药冲突阻断、草稿仓储缺失 fail-closed、`inputHash` 敏感度、`cross-formulary-mix-v1` 引擎标识及 `clinic.p0.core` v1 哈希保持，全部通过并已将隔离树清理至 clean。

---

## 4. 复核结论与流转

- 认定结论：**PASS**，符合 `VALIDATED_CANDIDATE` 准入标准。
- 工单状态流转：`ACI-0245.json` 状态由 `AWAITING_VALIDATION` 更新为 `VALIDATED_CANDIDATE`，并绑定报告 `VR-024501`。
- 未解决门禁与风险：
  - 诊所医生对 `clinic.p0.cross-check` 规则包的人类会签仍为 `BLOCKED`；
  - 真实 Medplum / PostgreSQL 及浏览器端端到端链路保持 `NOT_TESTED`；
  - 未经项目所有者审批授权，任何人不得执行 merge、push 或生产部署。
