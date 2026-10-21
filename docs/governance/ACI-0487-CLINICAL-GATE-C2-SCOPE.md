# ACI0487：临床门禁 C2 — 消费接线 / 适用性证明 / 医师 UI（设计冻结候选）

cursor@host | 2026-10-21 | `DRAFT_DESIGN_ONLY` / cycle1 返修 VR-048701（F01–F04）。  
Parent exact `b1b8898c32488b978c169136b87317f788cea394`（其上父 `540f00e05f0ae4b0bf158f4dfb8e7455b9ed99cc`；VR048602：C1 映射软件 ONLY PASS）。  
依赖：ACI0481 §3/C、ACI0485 修订边界、ACI0486 C1（0089 + mapping store/routes）、ACI0480 同版绑定、ADR-058（主树/job 只读快照权威；**不得**因 clone 缺文件宣称 ADR 不存在）。  
**本文件不是业务实现、不是完整切片 C、不是临床启用/V1 签收。** Codex 冻结后另派 WorkItem。无新医学许可、无 owner 必选闸。

---

## 1. 源码现状（C2 接线锚点）

| 环节 | 实际路径 / 符号 | C2 关系 |
|------|-----------------|--------|
| L4 生成/apply | `routes/medication-candidates.ts`；`MedicationCandidateRouteOptions`（**当前无** adoption/mapping/scope 依赖）；富化后 `bindWesternDrugCandidateToReviewedInstruction`；apply 再绑 | **必须**在 0480 `CONFIRMED` 后、`selectable` 前强制门禁；apply **对称再核** |
| app 接线缺口 | `app.ts` ~875 `registerMedicationCandidateRoutes(...)` **未**传入已有 `options.clinicPlatformSourceAdoptionStore`；同文件 ~816 已传给 adoption 路由 | C2 **必改** `app.ts` 转发 + options 类型增量 |
| 说明书加载 | `loadClinicReviewedDrugInstructions` + `canUseDrugInstructionSource` | **不放宽**；缺映射 ≠ 私有豁免 |
| C1 映射 | `ClinicInstructionOriginMappingRecord`：`tenantId+clinicId+knowledgeReleaseId+instructionId`；`revision`；tuple `PLATFORM_PRODUCT_INSTRUCTION/sourceId/versionId/contentSha256`；`BOUND\|REVOKED`；`PostgresClinicInstructionOriginMappingStore` 挂在 `ClinicPlatformSourceAdoptionStore.instructionOriginMappings` | origin SoT；scope **必须**钉住 instruction 身份 + `revision` |
| 纳入 A/B | `listAdoptions` / `decide`；`effectiveForClinic = ADOPTED ∧ currentlyEligible`；`evaluateSelectedPlatformProductInstructionForAdoption` | 映射 `currentlyEffective` **仅** BOUND∧平台 eligible，**不含** ADOPTED → gate 须另核纳入 |
| 结构化内容 digest | 既有 `medicationInstructionStructuredContentSha256`（`domain/medication-candidates.ts`）：canonical `drugCode/genericName/versionLabel/indications/contraindications/adultDosage/(pediatricDosage?)`；**≠** 平台 raw `contentSha256` / `sourceFileSha256` | scope 权威「已审结构化内容」hash；不发明 reviewId |
| 适用性模块 | `matchInstructionIndications`；`adultDosageAppliesToPatient`（固定 `ADULT_DOSAGE_MIN_AGE_YEARS=18`） | 路径 A 求值引擎；空 ICD → `INDICATION_CODE_NOT_ESTABLISHED` |
| 诊断权威输入 | `encounterConfirmedDiagnoses` ← Encounter 已确认 Condition | 结构化适用范围输入 |
| 知识列表 API | `GET /v1/knowledge/releases`；`GET /v1/knowledge/releases/:releaseId/drug-instructions`（`KNOWLEDGE_RELEASE_READ`） | UI 选说明书数据源 |
| clinic-api | 已有 `listKnowledgeReleases` / `getKnowledgeRelease`；**无** drug-instructions 列表客户端；已有产品纳入/版本列表客户端 | C2 加法 typed 投影 |
| 医生 UI | `KnowledgeSourcesPanel`；`PlatformProductInstructionAdoptionPanel`（0484 未决 key+body）；`DoctorTodayHome` | 映射/scope 面板复用未决恢复 |

**无**独立 L3 路由。C2 = 既有 L4 西药生成/apply + C1 映射/scope 可用性 UI。TCM 不启用。

---

## 2. 服务器门禁顺序（生成与 apply 相同）

对每个拟可选 `WESTERN_DRUG` 候选（0480 绑定结果之上），**同一**编排函数、**同源**绑定输入：

1. **0480**：`bindWesternDrugCandidateToReviewedInstruction` → 非 `CONFIRMED` → 既有 `NOT_ESTABLISHED`。绑定结果提供 `instruction.id` / `releaseId` / 结构化 evidence `contentSha256`（= `medicationInstructionStructuredContentSha256`）/ `sourceFileSha256`。  
2. **Origin（C1）**：`adoptionStore.instructionOriginMappings.getMapping({ tenantId, clinicId, knowledgeReleaseId, instructionId, … })`。  
   - 无行 / 非 `BOUND` / tuple 不全 / store 未配置或 `instructionOriginMappings` 缺失 → typed 弃答，**不可选**。  
   - **禁止**缺键 ⇒ 私有；**禁止**药名/drugCode/latest/title/单 hash 隐式绑定。  
3. **纳入 + 平台鲜活**：对映射完整 tuple，经既有 `listAdoptions({ catalogKind: PLATFORM_PRODUCT_INSTRUCTION, … })` 精确匹配 `sourceId+versionId+contentSha256`，须 `status===ADOPTED` 且 `effectiveForClinic===true`（或等价：行存在 + `evaluateSelectedPlatformProductInstructionForAdoption` → `currentlyEligible`）。缺行/非 ADOPTED/ineligible → 弃答。  
4. **适用性证明（§3 路径 A）**：读 scope；键与 live 映射 revision、结构化 content hash、审查快照一致且求值通过；否则 `APPLICABILITY_NOT_ESTABLISHED`，**仍不可选**。  
5. **既有 Safety**：assemble/apply 适应证·年龄检查 **保留**；不得绕过 BLOCKED。

**TOCTOU**：生成通过后，apply 时映射 REVOKE/rebind、纳入撤回、平台过期/hash 变、说明书结构化/审查变化、scope 修订不匹配 → apply **失败闭包**。

**Flag / 回滚（NON_NEGOTIABLE）**：管辖后 flag/卸接线 **只允许**关闭受影响 AI 生成/apply；**禁止**无门禁继续可选。手工病历/开方/L0/纳入/映射浏览保留。

---

## 3. 适用性证明合同（路径 A 技术冻结；路径 B 延后）

### 3.1 明确非证明

- 纳入 `applicability` 自由文本：**永不**单独使候选可选。  
- 禁止 NLP、空/非空 ICD 放宽、generic UI save = 临床确认。  
- AI **不得**发明适应证/人群医学界限；医师只从该说明书已审 `indications[].icd10Code` 勾选并显式确认。

### 3.2 路径 A（本切片唯一启用）：诊所结构化 ICD scope

**作用域键与绑定（F01 — 不得仅平台 tuple）**

| 字段 | 来源 / 规则 |
|------|-------------|
| `tenant_id`, `clinic_id` | 服务器信任上下文 |
| `knowledge_release_id`, `instruction_id` | 诊所已审说明书身份（0480 绑定） |
| `catalog_kind`, `source_id`, `version_id`, `content_sha256` | C1 映射完整平台 tuple（raw 原件 hash，**不是**结构化 digest） |
| `mapping_revision` | 写入时 `ClinicInstructionOriginMappingRecord.revision`；求值须 = 当前 BOUND 行 revision |
| `instruction_structured_content_sha256` | **复用**既有 `medicationInstructionStructuredContentSha256(instruction)`；求值时对 live `APPROVED` 说明书重算须逐字节相等 |
| `reviewed_by`, `reviewed_at` | 写入时快照 `StructuredDrugInstruction.reviewedBy/reviewedAt`（**不**发明 reviewId）；求值须与 live 一致，且 `reviewStatus==="APPROVED"` |
| `indication_icd10_codes` | **非空**数组；每码 ∈ 该 instruction 已审 `indications[].icd10Code`（服务器对照 live 说明书，禁止调用方自造） |
| `scope_revision` | 单调；CAS `expectedScopeRevision` |
| `confirmed_by` / `practitioner_reference` / `confirmed_at` / `correlation_id` | 同诊所 PHYSICIAN（与纳入 DECIDE 同资质解析） |
| `scope_payload_sha256` | 规范化上述 scope 载荷 hash（防篡改；实现自定算法，字段集合固定） |

**不设**本切片 `min_age_years`（F02）：年龄前提 **固定**调用 `adultDosageAppliesToPatient`（≥18）；不声明未求值的可配置更高下限。儿科/其他人群 → 弃答，另工单。

**求值（权威临床输入）**

1. Scope 行存在且上表绑定与 **当前** BOUND 映射 + live APPROVED instruction + ADOPTED∧eligible 一致。  
2. 诊断：`encounterConfirmedDiagnoses` → `matchInstructionIndications({ confirmedDiagnoses, indications: scopeCodesAsIndications })` 须 `MATCH`（无码仍 `INDICATION_CODE_NOT_ESTABLISHED`）。  
3. 年龄：`adultDosageAppliesToPatient` 须 `ALLOW`。  
4. 否则候选级弃答，`selectable=false`。

**失效 / 不自动继承（F01）**

| 事件 | 效果 |
|------|------|
| 映射 `REVOKE` | 旧 scope **不得**使 L4 可选；须新 BOUND 后医师 **重新**确认 scope |
| 映射 rebind（tuple 或 `revision` 变） | 旧行键不匹配 → 失效；**禁止**自动拷贝/继承到新 revision/tuple |
| 说明书结构化字段变（digest 变）、`reviewStatus` 非 APPROVED、`reviewedBy/At` 与快照不符 | 失效 |
| 纳入 REVOKE / 平台 `currentlyEligible=false` / raw hash 变 | 失效 |
| 同平台 raw 版本、另一 `instruction_id` 的不同抽取 | **各自**独立 scope；互不授权 |

Actor / CAS / idempotency / 审计 receipt / 撤回 / 重放原子性：对齐 C1 mapping/adoption 模式。

### 3.3 路径 B（延后）

Encounter 当次工作层确认：**本切片不实现、不设 owner A/B 选择**。需要时另工单；默认不授权新 Medplum 临床写。

### 3.4 Owner

**无**本切片必选 owner 医学策略项（删原 O1/O2）。路径 A 为既有 0485/规则允许的工程路线；Safety 与空 ICD 弃答保持。

---

## 4. 数据归属

| 数据 | 归属 |
|------|------|
| 平台产品说明书版本/hash/许可 | 平台 |
| C1 映射、A/B 纳入、§3.2 scope | `tenant_id+clinic_id` |
| Encounter/Patient/已确认诊断/正式处方 | Medplum/FHIR（经 integration） |
| L4 候选 run/audit | AI 工作层 / integration 审计 |
| 患者对象 | **禁止**进入映射/scope/共享知识表 |

不新增 privileged 平台直连；生产禁止内存权威 store。

---

## 5. 医师 UI / API（接上 C1，可恢复）

### 5.1 选数数据源与 typed 客户端（F04）

**权威列表（已有路由，不手抄 ID）**

1. `GET /v1/knowledge/releases` → 既有 `listKnowledgeReleases()`：选 release（展示 title/versionLabel/status）。  
2. `GET /v1/knowledge/releases/:releaseId/drug-instructions` → **新增** `listKnowledgeReleaseDrugInstructions(releaseId)`：返回 `data.instructions`（`StructuredDrugInstruction[]`）。  
3. 既有 `listPlatformProductInstructionVersions()`：选平台 tuple（展示 genericName/strength/manufacturer/versionLabel + gate）。  
4. 既有/新增 mapping GET/DECIDE；新增 scope GET/DECIDE。

**UI 主标签（IDs/hash 次级详情）**：药品通用名 `genericName`、厂家 `manufacturer`、规格 `strength` / `dosageForm`、版本 `versionLabel`、审查态 `reviewStatus`；`instructionId`/`releaseId`/`contentSha256`/`sourceFileSha256` 仅详情，**禁止**作为主导航或要求手抄。  
**禁止**按药名/hash 推断或自动 CONFIRM。

**最小投影类型（clinic-api）**：`KnowledgeDrugInstructionListItem` ⊆ 上述展示字段 + 完整 id/hash 供提交；元数据 stale/503/权限拒绝须显式错误态，不得清空未决写。

### 5.2 `clinic-api` 加法

- `listKnowledgeReleaseDrugInstructions(releaseId)`  
- `getClinicInstructionOriginMapping({ knowledgeReleaseId, instructionId })`  
- `decideClinicInstructionOriginMapping({ …, decision: CONFIRM\|REVOKE, expectedRevision, sourceId?, versionId?, contentSha256? }, idempotencyKey)`  
- `get/decideClinicProductInstructionClinicalScope`（PHYSICIAN；载荷含 §3.2 全绑定字段 + 勾选 ICD）  
- 响应始终 `clinicalSuggestionsEnabled: false` + notice（映射≠纳入≠适用性≠签署开方）。

### 5.3 UI 行为

- 面板流程：选 release → 选说明书（名/厂/规/版）→ 选平台版本（名/厂/规/版）→ CONFIRM 映射 → 勾选已审支持 ICD → 显式确认 scope。  
- 复用 `PlatformProductInstructionAdoptionPanel` 的 **按目标键** 未决 `idempotencyKey+exact body`：跨切换/元数据 503/无关 409 **保留**原未决，同 key 重试；有未决时推迟会丢快照的全局 reload（0484）。  
- 文案：无 BOUND / 无 ADOPTED / 无 scope / 平台 ineligible → L4 不可选；不自动 ADOPT/CONFIRM。  
- `packages/ui` / `design-tokens`；状态不只靠颜色。  
- **不**改 L4 点选为自动开方。

### 5.4 权限 / 审计

- 说明书列表读：`KNOWLEDGE_RELEASE_READ`。  
- 映射/scope 读/写：与 C1 一致 `PLATFORM_SOURCE_ADOPTION_READ/DECIDE` + PHYSICIAN（scope 若需新动作则 `authorization-actions` 最小加法，不扩护士代签）。  
- 敏感读/决定：同事务审计 + receipt；审计失败闭包。

---

## 6. 最小后继实施文件集与接线（F03 — 冻结后 WorkItem）

### 6.1 实际 wiring（不得遗漏）

| 点 | 现状 | C2 增量 |
|----|------|---------|
| Port | `ClinicPlatformSourceAdoptionStore`（含可选 `instructionOriginMappings`）；`ClinicInstructionOriginMappingStore` | 加法 `ClinicProductInstructionClinicalScopeStore`（get/decide） |
| Concrete | `PostgresClinicPlatformSourceAdoptionStore` 构造内 `new PostgresClinicInstructionOriginMappingStore(db)`；`clinical-write-runtime.ts` 已 `new PostgresClinicPlatformSourceAdoptionStore`；`server.ts` 已注入 app options | runtime **同库**再挂 `PostgresClinicProductInstructionClinicalScopeStore`；`server.ts` 转发新 store（若独立 option）或经 adoption 组合暴露 |
| `MedicationCandidateRouteOptions` | **无** adoption 字段 | 加法 `clinicPlatformSourceAdoptionStore?` + `clinicProductInstructionClinicalScopeStore?`（命名实施可微调） |
| `app.ts` `registerMedicationCandidateRoutes` (~875) | **未**传 adoption | **必须** `...(options.clinicPlatformSourceAdoptionStore ? { clinicPlatformSourceAdoptionStore: … } : {})` 及 scope 同理 |
| 路由内 | 生成/apply 各自调用 | 抽 `application/medication-candidate-clinical-gate.ts`；两处对称；store 缺省 → 503/typed 弃答，**无**生产内存回退 |
| 新鲜读 | — | mapping：`instructionOriginMappings.getMapping`；纳入：`listAdoptions` 精确 tuple（或最小加法 `getAdoptionByTuple`，二选一写清）；eligible：既有 `evaluateSelected…` / 投影 `effectiveForClinic`；scope：新 store；0480：既有 bind |

**禁止**：新 privileged 连接；domain 依赖 SQL；生产内存权威；大改 runtime。

### 6.2 预期文件

**新增**：`migrations/0090_clinic_product_instruction_clinical_scope.sql`；`domain/clinic-product-instruction-clinical-scope.ts`(+test)；`domain/clinic-platform-clinical-suggestion-gate.ts`；`ports/…-clinical-scope-store.ts`；`database/…-clinical-scope-store.ts`(+unit/pg)；`application/medication-candidate-clinical-gate.ts`；`InstructionOriginMappingPanel.tsx`(+test) 或等价挂载；`clinic-api.ts` 客户端加法。

**可触改**：`routes/medication-candidates.ts`；`MedicationCandidateRouteOptions`；**`app.ts`**；`clinical-write-runtime.ts`；`server.ts`（仅转发）；`routes/clinic-platform-source-adoptions.ts`（scope 路由可同模块）；`domain/medication-candidates.ts`（finding 码表）；`DoctorTodayHome.tsx`；必要时 `authorization-actions.ts`。

**禁止改**：0081–0089 字节；`canUseDrugInstructionSource` 语义；0480 binding 替换；旁路 medication-candidates；C1 CAS/receipt 历史。

**回滚**：停 L4 gate 接线与 AI 生成/apply；保留映射/纳入/scope/审计行；不删历史。

---

## 7. 相称回归与证据（实施阶段）

- Origin 缺失/非 BOUND、跨诊所、无 ADOPTED、平台过期、0480 换版/结构化 hash 漂移、scope 缺/mapping_revision 旧、诊断不匹配、年龄&lt;18、空 ICD。  
- 生成→apply 间 REVOKE/rebind/纳入撤回/审查变更。  
- Flag 关闭后无「无门禁可选」。  
- UI：releases + drug-instructions 投影；名/厂/规/版选择；未决 key+body 跨切换；权限拒绝/stale。  
- 旧 A/B/C1/0480/固定安全套件；Fresh PG/HTTP；UI 则浏览器。禁止弱化旧测。

---

## 8. 完成定义

| 状态 | 含义 |
|------|------|
| 本设计 cycle1 | F01 绑定+失效、F02 固定成人路径 A、F03 app/port 接线、F04 列表投影/未决恢复已写入合同 |
| 完整 C | C2 实现 + 安全复核证据齐 |
| 临床/V1 | **不在本合同** |

**剩余依赖**：Codex 冻结后实施工单；无 owner 医学必选项。C1 已过 ≠ C2 已实现 ≠ 临床启用。
