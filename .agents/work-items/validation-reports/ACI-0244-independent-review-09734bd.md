# ACI-0244 T1 中药会签与完整方剂建模独立复核报告（exact SHA 09734bd）

- 复核身份：`antigravity@host`（工单指定独立复核人，非实施者 `cursor@host`）；2026-09-19，Asia/Shanghai。
- 候选分支与提交：
  - 返修实施 SHA：`b81dd1345ebb9697af0f36c0b15d915df04c739f`
  - 治理冻结 tip SHA：`09734bd6ad822f30d0a04888562ae956641f36ac`（直接父提交为 `b81dd13`）
  - 前次复核父提交：`66f8850064221f908d51a239007c15a682307e9d`（前次复核失败 stamp）
  - 业务基线 E1 SHA：`50633f68ac1bdf383fafeee5005e2b57b9697a6a`（ACI-0243 E1 验证通过 tip）
  - 隔离目录：`C:/Temp/clinic-aci0244-t1`，分支 `candidate/aci-0244-t1`，检出 exact SHA `09734bd6ad822f30d0a04888562ae956641f36ac`。
- 变更范围与格式一致性：
  - 实施提交 `66f8850..b81dd13` 涉及 23 个文件，与 AgentOutput `changed_paths` 一致。
  - 治理提交 `b81dd13..09734bd` 涉及 5 个治理文件，与 AgentOutput `stamp_paths` 一致。
  - `git diff --check 50633f6..09734bd` PASS（零空白错误，零冲突标记）。
  - ESLint 与 Prettier 代码格式检查全部 PASS。
- 裁决结论：**PASS / VALIDATED_CANDIDATE**。
  - 证据等级：领域与路由 **`TESTED`**。
  - 规则会签人类门禁：**`BLOCKED`**（诊所医生对 `clinic.p0.tcm-core` 的会签未发生；`productionPinned: false`，`l4SafetyPassed: false`，生产中药推荐保持关闭）。
  - 物理真实集成与端到端：真实 Medplum、真实 PostgreSQL、浏览器 Playwright E2E 均为 **`NOT_TESTED`**。
  - 生产就绪状态：非生产就绪（`productionReady: false`）。
  - 严禁自行 merge/push/deploy；实施者未自签。签发 VR-024401 后移交项目所有者人类门禁（`project_owner@ai-clinic-os`）。

---

## 1. 三项 P1 阻断项返修审查核验

| #   | 阻断缺陷分类与要求                                                                                                                                                                                                                      | 独立复验取证与源码/测试核验                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 裁决                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **P1-1 真实方剂展开接线**<br>默认 `POST /v1/encounters/:encounterId/medication-candidates` 必须从本诊所 `ACTIVE+APPROVED` 读取 `getRelease` + `listFormulas` + 饮片身份绑定，测试不得以直接手工注入 `formulaComposition` 代替接线证据。 | **PASS**。<br>1. 路由层（`medication-candidates.ts:372-424`）在处理 `TCM_FORMULA` 候选时，根据候选的 `evidence` 提取 `releaseId`，严格调用 `catalog.getRelease`、`catalog.listFormulas` 与 `listApprovedClinicHerbIdentities`，通过新增的 `bindPublishedTcmFormulaComposition`（`tcm-formula-catalog-bind.ts`）在领域层完成方剂组成绑定（含 `herbCode`, `herbName`, `role`, `amountG`, `processing`, `processingSourceVersion`）。<br>2. 若方剂未发布、已撤回、跨诊所同码、版本不一致或多义，均结构化弃答或过滤。<br>3. `medication-candidates.test.ts` 补充了 6 个端到端正反例测试，全部通过默认 `SyntheticMedicationCandidateProposer` 和真实 Fastify 路由端到端请求，真实验证了十八反拦截、同物异名总量展开、缺组成/脏剂量弃答、已撤回 release 过滤与跨诊所隔离，不再将手工注入作为唯一证据。 | **PASS**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2   | **P1-2 `amountG` 脏数据与正十进制防线**<br>剂量必须是大于 0 的正十进制；非数字字符串（如 `"abc"`）、零、负数等脏值必须结构化返回 `TCM_AMOUNT_NOT_ESTABLISHED`，禁止放行或抛出未捕获异常。                                               | **PASS**。<br>1. `drug-dose.ts` 中实现 `parsePositiveDecimalAmount`，严格使用正则 `/^(?:0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | [1-9]\d{0,11})(?:\.\d{1,6})?$/` 并校验数值大于 0。<br>2. 方剂录入路由（`knowledge-clinic-formulas.ts:47-55`）对 `amountG` 增加 refine 校验，非法非正十进制拦截于 400 校验错误。<br>3. 展开器（`tcm-formula-expansion.ts:60-63`）直接调用 `parsePositiveDecimalAmount`，对非正十进制克数（如 `"abc"`, `"0"`, `"-1"`, `"1e3"`, `"NaN"`, 空白等）均返回 `{ ok: false, code: "TCM_AMOUNT_NOT_ESTABLISHED" }`，不会抛未分类异常，外层也不会将其误判为泛化的 `KNOWLEDGE_UNAVAILABLE`，保持候选 `selectable: false` 且不写入草稿。独立对抗探针与 Vitest 均 100% 验证。 | **PASS** |
| 3   | **P1-3 炮制受控字典与规则引擎校验**<br>炮制仅接受受控枚举，绑定目录版本，进入未会签中医规则引擎 `TCM_PROCESSING` 规则族；未知、未覆盖或版本不一致结构化弃答。                                                                           | **PASS**。<br>1. `tcm-processing.ts` 定义受控枚举 `RAW` / `PREPARED` 与目录版本 `clinic.p0.tcm-core.processing-v1`。<br>2. 展开器将 `processingCode` 与 `processingSourceVersion` 严格保留至 `TcmPrescriptionHerbLine`。<br>3. 中医安全规则引擎（`tcm-prescription-safety.ts:988-1063`）新增 `TCM_PROCESSING` 评估族，严格执行：版本不一致弃答 `TCM_PROCESSING_SOURCE_VERSION_MISMATCH`；规则未写入或未覆盖弃答 `TCM_PROCESSING_UNWRITTEN` / `TCM_PROCESSING_NOT_COVERED`；不适用弃答 `TCM_PROCESSING_NOT_APPLICABLE`；全部符合返回 `TCM_PROCESSING_COVERED`。<br>4. 在诊所医生完成正式会签前，整个中药规则包保持 `productionPinned: false`，中药引擎结论无论如何不能提升 `l4SafetyPassed`。                                                                                                     | **PASS**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

---

## 2. 核心不变量与临床安全红线审查

1. **西药核心规则包指纹完整性**：
   - `git diff 50633f6..09734bd -- services/integration/resources/safety/clinic-p0-core-v1.json` 输出为空，已会签西药包 `clinic.p0.core` v1 正文内容哈希保持完全不变。
2. **中西跨药种安全隔离**：
   - 候选提出与评估中，若同时包含中西药候选，严格返回结构化弃答 `CROSS_FORMULARY_UNAVAILABLE`；本工单未越界实现 X1 `clinic.p0.cross-check`。
3. **中药规则包生产钉扎与人类会签门禁**：
   - `clinicP0TcmCoreCandidatePin()` 返回 `productionPinned: false`；中药包整体通过结论在领域层映射时（`l4OutcomeForTcm`）严格保持 `l4SafetyPassed: false`。
   - 诊所医生会签人类门禁严格处于 `BLOCKED` 状态，软件或 AI 绝不伪造会签记录。
4. **处方草稿与正式签方边界**：
   - 点选用药候选（`/apply`）仅写入 `prescription_draft`，返回 `draftOnly: true, formalState: "blocked", signed: false`；不创建财务过账、不扣减库存、不进行药房发药。
   - 正式签方仍为执业医师独立、显式操作。
5. **知识版权与数据隔离**：
   - 自有方剂仅在同 `tenantId`、同 `clinicId` 范围生效，跨诊所同码方剂互不干扰；撤回状态的 release 不会被候选链路读取。

---

## 3. 独立执行验证命令与测试证据

所有验证均在隔离工作树 `C:/Temp/clinic-aci0244-t1`（exact SHA `09734bd`）独立执行：

1. **目标与回归套件（Vitest）**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run src/domain/tcm-formula-expansion.test.ts src/domain/tcm-formula-catalog-bind.test.ts src/domain/medication-candidates.test.ts src/domain/tcm-rule-pack-cosign.test.ts src/domain/knowledge-clinic-formula.test.ts src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts src/routes/knowledge-clinic-formulas.test.ts src/routes/medication-candidates.test.ts src/domain/clinical-safety-regression.suite.test.ts src/routes/prescriptions.test.ts src/routes/clinic-medical-profile.test.ts`
   - 结果：**12 passed (152 tests)**，耗时 3.62s。
2. **独立对抗性探针（Adversarial Probes）**：
   - 探针 1：`parsePositiveDecimalAmount` 对 `"abc"`, `"0"`, `"-1"`, `"-0.01"`, `"1e3"`, `"NaN"`, `null`, `undefined`, `""` 均返回 `null`，仅接收合规十进制数。-> **PASS**
   - 探针 2：`expandTcmCandidateForSafety` 针对非法剂量 `"abc"`，确定性结构化返回 `TCM_AMOUNT_NOT_ESTABLISHED`。-> **PASS**
   - 探针 3：`expandTcmCandidateForSafety` 针对非法炮制 `"任意非受控炮制"`，结构化返回 `TCM_PROCESSING_NOT_ESTABLISHED`。-> **PASS**
   - 探针 4：中药核心规则包实际内容哈希与 `clinicP0TcmCoreV1ContentHash` 常量完全一致，`processingCatalogVersion` 严格锁定。-> **PASS**
   - 探针 5：炮制来源版本不匹配时，引擎评估结果为 `ABSTAINED` 且 finding 标记为 `TCM_PROCESSING_SOURCE_VERSION_MISMATCH`。-> **PASS**
3. **TypeScript 严格类型检查**：
   - 命令：`node ./node_modules/typescript/bin/tsc --noEmit`
   - 结果：**PASS (0 error, 0 warning)**。
4. **ESLint 静态代码分析**：
   - 命令：`npx eslint (21 changed TS files)`
   - 结果：**PASS (0 error, 0 warning)**。
5. **Prettier 代码格式检查**：
   - 命令：`npx prettier --check (22 changed files)`
   - 结果：**PASS (All matched files use Prettier code style)**。
6. **Git Diff 格式检查**：
   - 命令：`git diff --check 50633f6..09734bd`
   - 结果：**PASS (0 whitespace error, 0 conflict marker)**。
7. **治理与工作项四检**：
   - `node .agents/scripts/check-governance.mjs` -> **PASS** (`AGENT_GOVERNANCE_CONSTRUCTION=PASS`)
   - `node .agents/scripts/check-work-items.mjs` -> **PASS** (`CONSTRUCTION_WORK_ITEMS=PASS`)
   - `node .agents/scripts/check-handoffs.mjs` -> **PASS** (`HANDOFF_CONTINUITY=PASS`, tasks=117)
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs` -> **PASS** (`SENSITIVE_LOG_SCAN=PASS`)
8. **迁移实验室自检**：
   - `node scripts/migration-lab/run-migration-lab.mjs --self-test` -> **PASS** (`ACI-0135 migration lab self-test: PASS`)

---

## 4. 证据等级与未验证边界（不假装全绿）

- **证据等级认定**：领域、路由与逻辑规则回归测试为 **`TESTED`**。
- **客观未测项与阻断项**：
  - **诊所医生人类会签（BLOCKED）**：`clinic.p0.tcm-core` 未获执业医师真实签署，生产中药推荐保持关闭，`l4SafetyPassed` 保持 `false`。
  - **真实物理数据库与平台集成（NOT_TESTED）**：真实 Medplum 服务与真实物理 FHIR 实体未运行。
  - **浏览器 E2E 自动化（NOT_TESTED）**：端到端浏览器 Playwright UI 交互未测试。
  - **前置工单门禁待批（PENDING）**：AP-023901、AP-024001、AP-024101、AP-024201、AP-024301 仍等待项目所有者签署。
  - **生产就绪度**：`productionReady: false`，非生产就绪。

---

## 5. 结论与移交

- 裁决：**PASS / VALIDATED_CANDIDATE**
- 报告 ID：`VR-024401`
- 移交主体：项目所有者 `project_owner@ai-clinic-os`（人类门禁审查 AP-024401）。
- 约束提醒：未获项目所有者最终验收（AP-024401）前，严格禁止合入 main、推送到远程仓库或执行生产部署；严禁使用 `/loop` 连到 X1/P1。
