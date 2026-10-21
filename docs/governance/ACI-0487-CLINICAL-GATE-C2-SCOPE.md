# ACI0487：临床门禁 C2 — 消费接线 / 适用性证明 / 医师 UI（设计冻结候选）

cursor@host | 2026-10-21 | `DRAFT_DESIGN_ONLY` / `READY_FOR_CODEX_FREEZE`。  
Parent exact `540f00e05f0ae4b0bf158f4dfb8e7455b9ed99cc`（VR048602：C1 映射软件 ONLY PASS，81/81 + types/lint/format）。  
依赖：ACI0481 §3/C、ACI0485 修订边界、ACI0486 C1（0089 + mapping store/routes）、ACI0480 同版绑定、ADR-058（主树/job 只读快照权威；**不得**因 clone 缺文件宣称 ADR 不存在）。  
**本文件不是业务实现、不是完整切片 C、不是临床启用/V1 签收。** Codex 冻结后另派 WorkItem。

---

## 1. 源码现状（C2 接线锚点）

| 环节 | 实际路径 / 符号 | C2 关系 |
|------|-----------------|--------|
| L4 生成/apply | `routes/medication-candidates.ts`；富化后 `bindWesternDrugCandidateToReviewedInstruction`（`application/medication-candidate-instruction-binding.ts`）；apply 再绑 | **必须**在 0480 `CONFIRMED` 后、`selectable` 前强制门禁；apply **对称再核** |
| 说明书加载 | `loadClinicReviewedDrugInstructions`（`adapters/.../clinic-reviewed-drug-instructions.ts`）+ `canUseDrugInstructionSource` | **不放宽**谓词；C1 无 private-origin 写路径 → C2 **不**把缺映射当私有豁免 |
| C1 映射 | `domain/clinic-instruction-origin-mapping.ts`；`PostgresClinicInstructionOriginMappingStore`；`GET/POST /v1/clinic/platform-source-adoptions/instruction-origin-mappings`；键 `tenant+clinic+knowledgeReleaseId+instructionId`；状态 `BOUND\|REVOKED`；目标仅 `PLATFORM_PRODUCT_INSTRUCTION` tuple | 消费侧权威 origin SoT |
| 纳入 A/B | `ClinicPlatformSourceAdoptionStore.decide/list*`；`effectiveForClinic = ADOPTED ∧ currentlyEligible`；`clinicalSuggestionsEnabled` 恒 false | PLATFORM 候选另查同 tuple **ADOPTED** + 鲜活 gate |
| 适用性模块（已有） | `domain/medication-candidate-applicability.ts`：`matchInstructionIndications`（确认诊断 ICD10 vs 说明书 `indications[].icd10Code`）、`adultDosageAppliesToPatient`（≥18） | **求值引擎复用**；**不是**纳入自由文本机器授权 |
| 诊断权威输入 | `encounterConfirmedDiagnoses`（`domain/medication-candidates.ts`）← Encounter 已确认 Condition | 结构化适用范围求值输入 |
| 医生 UI | `KnowledgeSourcesPanel`（三类纳入）；`PlatformProductInstructionAdoptionPanel`（产品纳入）；`DoctorTodayHome` 挂载；`clinic-api` **尚无** origin-mapping 客户端 | C2 须补 API+面板使 C1 医师可操作 |

**无**独立 L3 路由。C2 管辖面 = 既有 L4 西药生成/apply + C1 映射可用性 UI。TCM 不启用。

---

## 2. 服务器门禁顺序（生成与 apply 相同）

对每个拟可选 `WESTERN_DRUG` 候选（0480 绑定结果之上）：

1. **0480**：`bindWesternDrugCandidateToReviewedInstruction` → 非 `CONFIRMED` 则既有 `NOT_ESTABLISHED`（不变）。  
2. **Origin（C1）**：以绑定得到的 `instruction.id` + `instruction.releaseId` + 可信 `tenantId/clinicId` 调 `instructionOriginMappings.getMapping`（或同事务等价读）。  
   - 无行 / 非 `BOUND` / tuple 不全 / 映射 store 未配置或读失败 → typed 弃答，**不可选**（`CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED` / `…_MAPPING_*` / `…_STORE_UNCONFIGURED`）。  
   - **禁止**缺键 ⇒ 私有；**禁止**药名/drugCode/latest/title/单 hash 隐式绑定。  
3. **纳入 + 平台鲜活**：对映射 tuple `(PLATFORM_PRODUCT_INSTRUCTION, sourceId, versionId, contentSha256)` 读本诊所纳入行须 `ADOPTED`，并 `evaluateSelectedPlatformProductInstructionForAdoption`（或 store 等价）`currentlyEligible===true`。否则 `…_NOT_ADOPTED` / 平台 ineligible 码。  
4. **适用性证明（§3）**：未建立 → `APPLICABILITY_NOT_ESTABLISHED`，**仍不可选**（即使 1–3 通过）。  
5. **既有 Safety**：`assembleMedicationCandidateResult` / apply 适应证·年龄检查 **保留**；门禁不得绕过 BLOCKED。

**TOCTOU**：生成通过、apply 时映射 REVOKE/rebind、纳入撤回、平台过期/hash 变、适用性证据过期或修订不匹配 → apply **失败闭包**，不得沿用陈旧 `selectable`。

**Flag / 回滚（NON_NEGOTIABLE）**：一旦 C2 管辖 L4 西药路径，flag/卸接线 **只允许**关闭受影响 AI 生成/apply；**禁止**无门禁继续产出/apply 平台或 origin 未决可选候选。手工病历/开方/L0/纳入/映射浏览保留。Pre-C 源码仅历史证据。

---

## 3. 适用性证明合同（接既有 applicability，非自由文本）

### 3.1 明确非证明

- 纳入 `applicability` 自由文本：人读审计，**永不**单独使候选可选。  
- 禁止 NLP、非空即「适用全部」、generic UI save = 临床确认。  
- AI **不得**发明适应证/人群医学界限。

### 3.2 最小可执行证明（技术冻结候选 — 路径 A，推荐默认）

**诊所结构化适用范围（clinic-scoped，非患者行）**，加法存储（预期迁移 `0090_…`）：

| 字段 | 要求 |
|------|------|
| 作用域键 | `tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256`（与纳入/映射 tuple 一致） |
| `scope_revision` | 单调；CAS `expectedScopeRevision` |
| `indication_icd10_codes` | 非空字符串数组；须 ⊆ 该版本权威说明书已审 `indications[].icd10Code`（服务器对照 `loadClinicReviewed*`/绑定 instruction，禁止调用方自造码） |
| `min_age_years` | 可选；缺省按成人路径要求存在年龄且 ≥ `ADULT_DOSAGE_MIN_AGE_YEARS`（复用 `adultDosageAppliesToPatient`） |
| `confirmed_by` / `practitioner_reference` / `confirmed_at` / `correlation_id` | 同诊所 PHYSICIAN（与纳入 DECIDE 同资质解析） |
| `content_binding_sha256` | 规范化 scope 载荷 hash，防篡改 |

**求值（权威临床输入）**：

- 诊断：`encounterConfirmedDiagnoses` → `matchInstructionIndications({ confirmedDiagnoses, indications: scopeCodesAsIndications })` 须 `MATCH`。  
- 年龄：snapshot `birthDate`→`ageYears` → `adultDosageAppliesToPatient` 须 `ALLOW`（若 scope 声明儿科则 **本切片不启用**，保持弃答直至另工单）。  
- 失败 → 候选级 `APPLICABILITY_NOT_ESTABLISHED` / `INDICATION_*` / `PEDIATRIC_*`（既有码可映射），`selectable=false`。

无 scope 行或修订与映射/纳入版本不一致 → 弃答。

### 3.3 备选证明（路径 B — 须 owner 二选一后方可编码启用）

**当次 Encounter 医师显式确认（AI 工作层收据，非 Medplum 正式医嘱）**：

| 字段 | 要求 |
|------|------|
| `tenant_id, clinic_id, encounter_id, patient_id` | 服务器从 Encounter 权威解析，不信 body |
| `candidate_identity` | `candidateId` + instructionId/releaseId/version + 平台 tuple + evidence content/sourceFile hash |
| `decision` | `CONFIRM_FOR_ENCOUNTER` \| `REJECT` |
| actor / PractitionerRole / 时间 / idempotency / correlation | 同 PHYSICIAN 门禁 |
| 存储 | Integration 工作表或等价 receipt；**不**写入共享知识；**不**冒充 MedicationRequest |

无此收据 → 仍 `APPLICABILITY_NOT_ESTABLISHED`。路径 B 若升级为 FHIR 临床事实 → **另 ADR**（本设计默认不授权新 Medplum 临床写）。

### 3.4 Owner 策略选择（精确字段；未选则路径 A 可先落地存储+API，但 L4 可选仍 fail-closed 直至证明求值接线）

| ID | 问题 | 选项 |
|----|------|------|
| O1 | PLATFORM 西药 L4 可选前适用性证明形态 | **A** 诊所结构化 ICD 范围（§3.2）；**B** Encounter 工作层当次确认（§3.3）；**A+B** 两者皆需 |
| O2 | 结构化范围是否允许空 ICD「仅年龄」 | **否**（默认，与 `matchInstructionIndications` 无码即弃答一致）；**是**（须书面接受更宽风险，本设计不推荐） |

---

## 4. 数据归属

| 数据 | 归属 |
|------|------|
| 平台产品说明书版本/hash/许可 | 平台 |
| C1 映射、A/B 纳入、§3.2 scope | `tenant_id+clinic_id` |
| Encounter/Patient/已确认诊断/正式处方 | Medplum/FHIR（经 integration） |
| L4 候选 run/audit、§3.3 工作收据 | AI 工作层 / integration 审计 | 
| 患者对象 | **禁止**进入映射/scope/共享知识表 |

不新增 privileged 平台直连；不默认内存权威 store。

---

## 5. 医师 UI / API（接上 C1，可恢复）

### 5.1 `clinic-api` 加法

- `getClinicInstructionOriginMapping({ knowledgeReleaseId, instructionId })`  
- `decideClinicInstructionOriginMapping({ …, decision: CONFIRM\|REVOKE, expectedRevision, sourceId?, versionId?, contentSha256? }, idempotencyKey)`  
- 响应始终展示 `clinicalSuggestionsEnabled: false` + notice（映射≠纳入≠适用性≠签署开方）。  
- 若选路径 A：`get/decideClinicProductInstructionClinicalScope`（PHYSICIAN + 同授权动作族或加法 `…_SCOPE_DECIDE`，复用 membership/资质解析，不扩护士代签）。

### 5.2 UI

- 新轻量面板或挂在 `PlatformProductInstructionAdoptionPanel` 旁：**说明书 identity（releaseId/instructionId/hash）→ 平台 tuple → BOUND/REVOKED/unbound → 医师 CONFIRM/REVOKE**；复用纳入面板的 idempotency 未决锁、409 重载、503 降级、同 key 重试。  
- 产品纳入面板保持；增加「无 BOUND 映射则 ADOPT 后仍不可 L4」状态文案（不自动 ADOPT/CONFIRM）。  
- 路径 A：结构化 ICD 多选（仅展示说明书已有码）+ 明确确认按钮。  
- `packages/ui` / `design-tokens`；状态不只靠颜色。  
- **不**改 L4 点选为自动开方；Safety/患者匹配/医师终选保留。

### 5.3 权限 / 审计

- 读/写映射：既有 `PLATFORM_SOURCE_ADOPTION_READ/DECIDE` + PHYSICIAN（与 C1 路由一致）；敏感读审计。  
- Scope 决定：同事务审计+receipt；失败闭包。

---

## 6. 最小后继实施文件集（冻结后 WorkItem；非本 job）

**预期新增**

- `migrations/0090_clinic_product_instruction_clinical_scope.sql`（若 O1=A 或 A+B）  
- `domain/clinic-platform-clinical-suggestion-gate.ts`（origin→adoption→eligible→applicability 编排纯函数）  
- `domain/clinic-product-instruction-clinical-scope.ts` (+test)  
- `ports`/`database` scope store (+unit/pg test)  
- `application/medication-candidate-clinical-gate.ts`（生成/apply 调用点）  
- `apps/doctor-web/.../InstructionOriginMappingPanel.tsx` (+test)  
- `clinic-api.ts` 客户端加法  

**可触改（最小）**

- `routes/medication-candidates.ts`（接线 gate；失败码进入 findings/`selectable`）  
- `routes/clinic-platform-source-adoptions.ts`（scope 路由若需要同模块）  
- `domain/medication-candidates.ts` abstention/finding 码表加法  
- `DoctorTodayHome.tsx` 挂载映射/scope UI  
- `authorization-actions.ts` 仅当 scope 需新动作  

**禁止改**：0081–0089 字节；`knowledge-provenance` / `canUseDrugInstructionSource` 语义；0480 binding 替换；medication-candidates 以外旁路；C1 CAS/receipt 历史。

**回滚**：停 L4 gate 接线与 AI 生成/apply；保留映射/纳入/scope/审计；不删历史。

---

## 7. 相称回归与证据（实施阶段）

- Origin 缺失/冲突、非 BOUND、跨诊所、无 ADOPTED、平台过期/撤回、0480 换版、适用性无 scope、诊断不匹配、年龄未建立。  
- 生成→apply 间 REVOKE/rebind/纳入撤回。  
- Flag 关闭后无「无门禁可选」回归。  
- 映射/纳入 idempotency OUTCOME_UNKNOWN 同 key 恢复。  
- 固定临床安全套件；手工 L0；旧 A/B/C1/0480 回归。  
- Fresh PG/HTTP；UI 变更则浏览器。禁止弱化旧测。

---

## 8. 完成定义

| 状态 | 含义 |
|------|------|
| 本设计 | 消费顺序、适用性合同、UI/API、文件集已锚定源码 |
| 完整 C | C2 实现 + O1 证明接线 + 安全复核证据齐 | 
| 临床/V1 | **不在本合同** |

**剩余依赖**：Owner **O1/O2**；其余技术（码名、0090 列、面板挂载点）由 Codex 冻结后实施工单自定。C1 已过 ≠ C2 已实现 ≠ 临床启用。
