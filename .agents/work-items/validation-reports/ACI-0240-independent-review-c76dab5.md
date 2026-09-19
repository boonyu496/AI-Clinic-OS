# ACI-0240 S1 剩余患者事实适用性与整方安全重评独立复核报告（exact SHA c76dab5）

- 复核身份：`antigravity@host`（工单指定独立复核人，非实施者 `cursor@host`）；2026-09-19，Asia/Shanghai。
- 候选分支与提交：
  - 候选代码 SHA：`c6cb9844d35fa804266acfb41b82147e812910a5`
  - 治理冻结 tip：`c76dab5eced8eec12a2bd190667f91830017b9c7`（直接父提交为 `c6cb984`）
  - 业务基线 Parent SHA：`0acaaec3abe4e0ecd33aef0f71b1776245e0103b`（即 ACI-0239 验证通过 tip）
  - 隔离目录：`C:/Temp/clinic-aci0240-s1`，detached 检出 exact SHA `c76dab5eced8eec12a2bd190667f91830017b9c7`。
- 变更范围一致性：
  - `git diff --name-only 0acaaec3abe4e0ecd33aef0f71b1776245e0103b..c76dab5eced8eec12a2bd190667f91830017b9c7` 共 26 个文件，与 AgentOutput `changed_paths` **100% 吻合**。
  - `git diff --check` 无冲突标记，无格式及空白行警告。
  - 全 26 个变更文件 `prettier --check` 全部通过。
- 裁决结论：**PASS / VALIDATED_CANDIDATE**。
  - 证据上限：**`TESTED`（内存领域与路由模拟）**。
  - 缺口与未测项：真实 Medplum/FHIR 与浏览器 E2E 仍为 **`NOT_TESTED`**；R1 内存候选 run/audit 仍为 **`BLOCKED`**；不是 `PRODUCTION-READY`。
  - 严禁自行 merge/push/deploy；实施者未自签。移交项目所有者人类门禁（`project_owner@ai-clinic-os`）。

---

## 1. 前序 53e262f 阻断缺陷返修核验（P1-1 ～ P1-5）

| #    | 缺陷项（前序审查发现）                                         | 本次独立复验取证与断言核对                                                                                                                                                                                                                                                                                                                                                            | 裁决 |
| ---- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| P1-1 | 在用药被当作本次处方行，缺剂量时误阻断开方                     | **PASS**。在用药代码移入 `patientContext.currentMedicationCodes`，不再组装入 `assembleWholePrescriptionSafetyLines` 处方行。实测无关在用药 `SYN.WARF` 搭配完整 `SYN.AMOX` 候选时，不会误触发 `MISSING_DOSE/ROUTE/FREQUENCY/DURATION` 阻断，apply 允许写入草稿；同时若在用药与候选存在相互作用（如 `SYN.WARF` + `SYN.ASPIRIN`）仍准确触发 `INTERACTION_MATCH` 阻断，兼顾安全与可用性。 |
| P1-2 | “精确 ICD 匹配”没有校验编码体系（SNOMED 同码冒充）             | **PASS**。`matchInstructionIndications` 增加 `isApprovedIcd10System(system)` 强校验，仅接受 `http://hl7.org/fhir/sid/icd-10` 与 `urn:ai-clinic:nhc-icd10-clinical:2.0`。实测 `system: http://snomed.info/sct, code: J03.9` 无法匹配已审核说明书 J03.9 适应证，返回 `ABSTAIN / INDICATION_NOT_MATCHED`。                                                                               |
| P1-3 | Observation 安全概念映射接受任意非空编码体系（LOINC 同码冒充） | **PASS**。`hasMappedCode` 严格限定 `coding.system === "http://snomed.info/sct"`。实测 `system: http://loinc.org, code: 235856003` 不会建立肝功能受损事实，`hepaticFunction` 保持 `NOT_ESTABLISHED`，阻止跨体系同码碰撞。                                                                                                                                                              |
| P1-4 | 显式验收项 `EXPIRED` 未实现                                    | **PASS**。`isCurrentObservation` 严格依据 ADR-008 时钟偏差核验 `effectiveDateTime`（<= capturedAt + 5 分钟）：缺失、非法解析或未来超期时间均判定为 `EXPIRED`；`assemblePregnancy` 与 `assembleOrgan` 在有匹配但时间超期时准确生成 `family.status = "EXPIRED"`，且值保持 `NOT_ESTABLISHED`，不发明未批准的临床回顾窗口。                                                               |
| P1-5 | Observation 单页 100 截断未 fail-closed                        | **PASS**。`MedplumClinicalGateway.listSafetyObservations` 增加了 `if (observations.length >= 100)` 检查，触发时抛出 502 `CLINICAL_RECORD_PAGE_OVERFLOW` 明确安全中断，防止截断导致遗漏禁忌或对立事实。已包含 100 条边界测试。                                                                                                                                                         |

---

## 2. 独立执行验证命令与结果

所有命令均在隔离工作树 `C:/Temp/clinic-aci0240-s1`（detached HEAD `c76dab5`）独立执行：

1. **定向 Integration Vitest 单元与路由测试**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/medication-candidate-applicability.test.ts src/domain/safety-fact-snapshot.test.ts src/routes/medication-candidates.test.ts src/adapters/medplum/medplum-clinical-gateway.test.ts`
   - 结果：**PASS**（4 files, 114 passed）。
2. **处方路由相关回归**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/prescriptions.test.ts`
   - 结果：**PASS**（1 file, 28 passed）。
3. **Doctor Web 前端组件测试**：
   - 命令：`corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/workspace/MedicationCandidatesPanel.test.tsx src/workspace/candidate-apply-gate.test.ts`
   - 结果：**PASS**（2 files, 16 passed）。
4. **前后端 TypeScript 静态类型检查**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit; corepack pnpm --filter @ai-clinic/doctor-web exec tsc --noEmit`
   - 结果：**PASS**（无任何类型错误）。
5. **代码规范与格式检查**：
   - ESLint：15 个变动 TS/TSX 文件通过（0 error, 0 warning）。
   - Prettier：26 个变动文件通过 `prettier --check`（无格式漂移）。
6. **治理与工作项四检**：
   - `node .agents/scripts/check-work-items.mjs` -> **PASS** (`CONSTRUCTION_WORK_ITEMS=PASS`)
   - `node .agents/scripts/check-handoffs.mjs` -> **PASS** (`HANDOFF_CONTINUITY=PASS`, 113 tasks)
   - `node .agents/scripts/check-governance.mjs` -> **PASS** (`AGENT_GOVERNANCE_CONSTRUCTION=PASS`)
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs` -> **PASS** (`SENSITIVE_LOG_SCAN=PASS`)

---

## 3. 证据等级与未验证边界（不伪造全绿）

- **证据等级上限**：`TESTED`（组件/路由/领域契约级）。
- **客观缺口与保留项**：
  - **R1 缺口（BLOCKED）**：生产接线依然为内存版 candidate run/audit 仓储，服务重启后历史候选丢失，持久回执待 R1 解决。
  - **真实外部集成（NOT_TESTED）**：未连接真实 Medplum FHIR 服务进行 Observation 真实检索取证。
  - **浏览器 E2E 缺口（NOT_TESTED）**：未在多端真实浏览器环境运行 Playwright 链路。
  - **生产就绪度**：`productionReady: false`。

---

## 4. 结论与移交

- 判定：**PASS / VALIDATED_CANDIDATE**。
- 移交主体：`project_owner@ai-clinic-os`（人类门禁）。
- 约束提醒：未获项目所有者最终验收与书面授权前，严禁将代码合入 `main`、严禁推送到远程仓库、严禁部署。
