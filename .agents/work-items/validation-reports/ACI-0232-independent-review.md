# ACI-0232 WP-3.2 L4 用药候选软件切片独立复核报告 (VR-023201)

- **复核工单：** ACI-0232（Knowledge Phase 3 WP-3.2，L4 用药方案候选软件切片）
- **复核报告编号：** VR-023201
- **被审代码 SHA：** `70a185a12d966e20f17e767531d19fce01ac2999`
- **基底提交 SHA：** `d22a52c740c55cc0e3ac7ae9368a9b03a5b086f5` (WP-3.1 独立复核关闭 tip)
- **实施者身份：** `cursor@host`（工作树 `D:\chengxu\clinic-os-phase3-wp32`，分支 `candidate/knowledge-phase3-wp32`）
- **独立复核者身份：** `antigravity@host`（三权分立，非实施者，满足协议要求）
- **审批主体：** `project_owner@ai-clinic-os`
- **隔离复核目录：** `C:\Temp\clinic-aci0232-review-70a185a`
- **复核模式：** `TESTED / IN-MEMORY-RUNS / SOFTWARE-SLICE-ONLY`
- **复核结论：** **PASS**（工单保持 `AWAITING_VALIDATION`，等待项目所有者人类门禁审查；未自签、未 merge、未 push、未 deploy）

---

## 1. 隔离检出与改动范围核实

1. **环境与工作树隔离**：
   - 从候选库全新克隆到干净隔离目录 `C:\Temp\clinic-aci0232-review-70a185a`，检出 exact SHA `70a185a12d966e20f17e767531d19fce01ac2999`；
   - 依赖安装使用 `corepack pnpm install --offline --frozen-lockfile` 离线完成，无外部网络下载，无未经授权的新依赖引入。
2. **改动路径核验**：
   - `git diff --name-only d22a52c 70a185a` 共 35 个文件；
   - 与 `.agents/work-items/agent-outputs/ACI-0232.json` 中的 `changed_paths` 进行双向比对，35/35 文件 100% 精确匹配；
   - 代码格式检查：业务代码与测试代码零空白告警；仅实施者在 `AI-HANDOFF.md` 追加的部分交接记录含几处行尾空白（非代码）。

---

## 2. 合同与宪法安全核验 (AGENTS.md / ADR-035)

- **C1 权限与三权分立**：集中动作 `MEDICATION_CANDIDATE_REQUEST` 严格限定允许角色为 `DOCTOR`，且必须具备 `PHYSICIAN` 资质。护士、管理员、无医师资质人员及 AI 一律 403 拒绝。
- **C2 诊断前置门禁**：`encounterConfirmedDiagnoses` 严格限定必须属于当前接诊 (`encounterId`) 的已确认诊断。无诊断或诊断属于其他接诊时，强制结构化弃答 `NO_CONFIRMED_DIAGNOSIS`，绝不出候选。
- **C3 确定性 Safety Engine 先行**：所有候选方案在展示给医生前，必须通过确定性安全规则引擎（西药走已会签 `clinic.p0.core` v1，JSON 正文未改动；中药走候选 `clinic.p0.tcm-core` v1）。
- **C4 中药包未会签隔离**：中药规则引擎即使返回 `overall: PASS`，L4 层面依然严格判定 `l4SafetyPassed: false`，`l4Overall: "ABSTAINED"`，`rulePackProductionPinned: false`。未会签规则绝不冒充生产通过。
- **C5 跨药种中西医并用阻断**：在缺少跨药种规则包（`clinic.p0.cross-check`）时，检测到中西药混合推荐立刻结构化弃答 `CROSS_FORMULARY_UNAVAILABLE`。
- **C6 候选点选仅入草稿**：点击候选仅填入处方草稿行项目，绝对不创建 `MedicationRequest`，绝对不自动签署、收费或发药。返回数据标明 `signed: false, draftOnly: true, formalState: "blocked"`。
- **C7 阻断项不可点选**：`BLOCKED` 候选前端按钮置灰禁用，后端 `apply` 接口对非可选/BLOCKED 候选强制抛出 409 `MEDICATION_CANDIDATE_BLOCKED`。
- **C8 目录未绑定拒绝**：候选若未绑定诊所药品目录，抛出 409 `MEDICATION_CANDIDATE_CATALOG_UNBOUND`，严禁写入未知药物。
- **C9 审计写入失败 Fail-Closed**：`audit.recordGeneration` 若发生持久化故障，整个 L4 请求立刻以 503 `L4_MEDICATION_CANDIDATE_AUDIT_FAILED` 失败关闭，零候选输出。
- **C10 演示卡片免责标注**：医生工作台保留的原硬编码翡翠绿卡片已更新副标题为 `demoAiRecommendationDisclaimer` ("演示占位，不是 L4 候选，未经 Safety Engine")，杜绝误导。
- **C11 模型边界与降级保护**：默认使用确定性 `SyntheticMedicationCandidateProposer`；OpenAI 兼容模型提出器存在但明确未接线并抛错；知识或安全引擎故障时显式降级，绝不阻塞医生手工接诊、开方与处置。

---

## 3. 独立对抗性探针实测结果

在隔离环境中编写并执行了 6 项对抗性探针（探针已清理，工作树保持 clean）：

1. **PROBE 1: DOCTOR 无 PHYSICIAN 执业资质调用 L4 接口** -> 403 阻断 PASS；
2. **PROBE 2: 工作台患者与接诊患者 ID 不匹配** -> 409 `MEDICATION_CANDIDATE_PATIENT_SCOPE_MISMATCH` 阻断 PASS；
3. **PROBE 3: 存在其他接诊诊断但本接诊无确认诊断** -> 200 结构化弃答 `NO_CONFIRMED_DIAGNOSIS` PASS；
4. **PROBE 4: 未绑定药品目录候选** -> 安全规则因无用量而阻断，或后端 apply 阻断 409 PASS；
5. **PROBE 5: 跨诊所隔离（诊所 A 候选试图由诊所 B 点选）** -> 403/404 隔离 PASS；
6. **PROBE 6: 候选数量截断** -> 严格截断至上限 4 项 PASS。

---

## 4. 全套自动化测试与质量门禁

- **Integration 定向测试 (5 文件 / 46 测试)**：100% PASS
  - `src/domain/audit-coverage-catalog.test.ts` (4 tests) PASS
  - `src/domain/authorization.test.ts` (20 tests) PASS
  - `src/domain/medication-candidates.test.ts` (8 tests) PASS
  - `src/domain/clinical-safety-regression.suite.test.ts` (5 tests) PASS
  - `src/routes/medication-candidates.test.ts` (9 tests) PASS
- **Doctor Web 全套单测 (35 文件 / 191 测试)**：100% PASS（含 `MedicationCandidatesPanel.test.tsx`）
- **类型检查 (tsc --noEmit)**：
  - `corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit` PASS（0 errors）
  - `corepack pnpm --filter @ai-clinic/doctor-web exec tsc --noEmit` PASS（0 errors）
- **4 项治理脚本检查**：
  - `validate:agent-governance` PASS
  - `validate:work-items` PASS
  - `validate:handoffs` PASS (105 tasks)
  - `scan:sensitive-logs` PASS

---

## 5. 未验证事项与非生产声明 (NON-CLAIMS)

本候选属于 ADR-035 接受的**软件切片**，严禁宣称 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`：

1. 真实物理 PostgreSQL 生产数据库迁移与物理并发测试未运行（当前使用内存仓储适配器）；
2. 真实外部大模型 API 端点联调未运行（保持合成提出器）；
3. 多端浏览器物理走查与真实网络 E2E 未运行；
4. 中药规则包 `clinic.p0.tcm-core` 尚未正式会签，跨药种规则包 `clinic.p0.cross-check` 尚未授权实现。

---

## 6. 复核结论

**复核判定：PASS**。
候选代码 SHA `70a185a12d966e20f17e767531d19fce01ac2999` 完全满足 ACI-0232 软件切片验收标准与仓库宪法。工单保持 `AWAITING_VALIDATION`，提交项目所有者进行人类门禁审查。
