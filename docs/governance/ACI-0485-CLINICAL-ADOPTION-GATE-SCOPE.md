# ACI0485：切片 C 临床资格门禁 — 实施范围合同（设计冻结候选）

cursor@host | 2026-10-21 | `DRAFT_DESIGN_ONLY` / cycle1 返修（VR048501）/ `READY_FOR_CODEX_REFREEZE`。  
Parent exact `52c8e530319ced3ae852ffc21f8caad5241a309f`（其上 `f69954f237bca050871f04ac51a29d6f07ab873a`）。0484 VR048403 软件 B 限定 PASS；本切片仍为设计合同。  
**本文件不是业务实现、不是临床启用、不是全 V1/诊所签收。** Codex 独立再核冻结后，方可另派业务 WorkItem。

映射：V1 W12/REQ-W12/KNOW-01/G1-03-A 切片 C；依赖权威 `ACI-0481` §3 切片 C；方向权威 **ADR-058**（主树已存在；本 job 只读快照 `ADR-058-PLATFORM-SOURCE-VERIFICATION-AND-CLINIC-ADOPTION.md` 与主树同文；**不得再声称 ADR-058 不存在**。旧工程 clone 缺文件仅属检出缺口，以主树/job 快照为准）。承接 ACI0480 W13 同版证据绑定、ACI0482/0483/0484 纳入 primitive（A/B），不重写已接受 validators。

---

## 0. 设计准则对照（任务 7 条）

| # | 本合同交付 |
|---|------------|
| 1 | §1 源码级消费边界（真实函数/字段/接线；区分 L0/元数据/call/overlay vs L4） |
| 2 | §2 最小服务器权威门禁谓词与闭包弃答 |
| 3 | §3 保留 0480 / Safety / 独审 / 当次确认；纳入 ≠ 签署开方 |
| 4 | §4 鲜活度 / TOCTOU / 读审计 / 缺库行为；政策歧义记开放问题 |
| 5 | §5 最小 exact 后继路径、弃答兼容、放置、迁移必要性、回滚 |
| 6 | §6 相称回归与证据要求 |
| 7 | **仅本文件**；无业务/迁移/旧文档/行政/.cursor/测试执行 |

---

## 1. 实际消费边界（核源码，不猜未实现 API）

### 1.1 已存在的 L4 临床候选通路（唯一已接线「候选」主路径）

| 层 | 实际符号 | 作用 |
|----|----------|------|
| Route | `services/integration/src/routes/medication-candidates.ts` | Encounter 用药候选生成与 `…/apply`（草稿写，非 MedicationRequest 签署） |
| Proposer | `adapters/medication-candidates/knowledge-based-medication-candidate-proposer.ts`；版本常量 `l4ClinicalKnowledgeProposerVersion` = `clinical-knowledge-proposer-v1.w13-instruction-evidence`（`domain/medication-candidates.ts`） | 基于诊所已发布知识证据提出候选 |
| Clinic loader | `loadClinicReviewedDrugInstructions` / `loadClinicReviewedHerbs` / `loadClinicReviewedFormulas`（`adapters/medication-candidates/clinic-reviewed-drug-instructions.ts`） | 读 **诊所** `KnowledgeReferenceCatalogRepository`：`ACTIVE`+`APPROVED`+既有 provenance 谓词；**不读** `clinic_platform_source_adoption` |
| 0480 绑定 | `application/medication-candidate-instruction-binding.ts`：`bindWesternDrugCandidateToReviewedInstruction` / `applyWesternInstructionBindingToCandidate` | 在已加载 `reviewedInstructions` 内按 evidence 的 instructionId/releaseId/version/code + tenant/clinic **精确匹配**；失败 → `instructionStatus: NOT_ESTABLISHED`；**禁止** latest-by-code |
| Safety | `assembleMedicationCandidateResult` + `safetyRulePackProvider` + TCM pack（同 route） | 确定性 Safety；不可用 → run 级 `SAFETY_ENGINE_UNAVAILABLE` 弃答 |
| Apply 再绑定 | 同 route apply 分支再次 `loadClinicReviewedDrugInstructions` + `bindWesternDrugCandidateToReviewedInstruction` | 点选时再核同版说明书；适应证/年龄弃答 → 409 |
| Audit | `L4_MEDICATION_CANDIDATE_GENERATED` / `L4_MEDICATION_CANDIDATE_APPLIED` | 跑次/应用审计；失败闭包 |

**装配**：`app.ts` 将 `medicationCandidate*` 与 `clinicPlatformSourceAdoptionStore` **并列可选注入**；当前 medication-candidates 路由选项 **零引用** adoption store（Grep 无交叉）。

**L3**：本 Integration 树内 **未发现** 独立 `diagnosis-candidate` / `L3_*` 路由或 proposer。切片 C 的「L3/L4」在现状下应读作：**已存在的 L4 用药候选路径** + 将来任何 L3 必须复用同一门禁 primitive（不得另造旁路）。

### 1.2 已存在的诊所纳入通路（A/B，非临床候选启用）

| 层 | 实际符号 | 作用 |
|----|----------|------|
| Port | `ClinicPlatformSourceAdoptionStore`：`listAdoptions` / `decide` / `listProductInstructionVersions` | 生产须 SQL；内存仅测 |
| SQL | `database/clinic-platform-source-adoption-store.ts`；内部 `loadAdoptionRow`（`FOR UPDATE`，decide 事务） | 键：`tenant_id+clinic_id+catalog_kind+source_id+version_id+content_sha256` |
| Domain A | `evaluateSelectedPlatformSourceForAdoption`；`projectPublicAdoption` | 三类目录；`effectiveForClinic = status===ADOPTED && platformGate.currentlyEligible`；**`clinicalSuggestionsEnabled` 恒 `false`** |
| Domain B | `evaluateSelectedPlatformProductInstructionForAdoption`；`productSnapshotToPlatformReference` → 既有 `normalizePlatformDrugReference` + `isClinicallyUsablePlatformInstruction` | 产品说明书纳入闸；同样不启用候选 |
| Routes | `GET/POST /v1/clinic/platform-source-adoptions`；`GET …/product-instruction-versions` | 纳入读写；响应声明非签署/非开方/非启用候选 |
| 迁移 | `0087_clinic_platform_source_adoption.sql`；`0088_clinic_platform_product_instruction_adoption.sql` | A/B 已落；完整 C 接线在缺权威 origin→平台 tuple 映射时 **须** §5.1.5 加法存储（见下） |

### 1.3 明确区分（禁止混称）与来源判定顺序（F01）

| 能力 | 现状 | 与切片 C |
|------|------|----------|
| L0 目录/药品元数据浏览 | `GET /v1/knowledge/sources`、`platform-drug-references*`、纳入列表 | **不依赖** ADOPTED；C 不得改为依赖 |
| Platform call / overlay | ADR-056 路径；纳入 ≠ call | C **不改** call 成功语义 |
| 诊所已审说明书 loader | `loadClinicReviewed*` | C **不得**弱化独审/provenance；**不得**把 `reviewStatus`/`ready`/`clinicallyUsable` 改义为 ADOPTED |
| 西药 loader 已授权来源（实核） | `canUseDrugInstructionSource`：**仅** `SYNTHETIC_TEST_ONLY`，或 `FIRST_PARTY_LICENSED` 且 `sourceProvenance.purpose === STRUCTURED_DRUG_INSTRUCTION` | **`FIRST_PARTY_CLINIC_AUTHORED` + `INTERNAL` 不能因此新获西药 L4 资格**；C 不得把「缺 platform keys」改读成私有豁免 |
| 平台 chunk 摄取进 retrieval | ACI0481 已记：**尚未**进入 `knowledge-retrieval` chunk / `loadClinicReviewed*` | C **禁止臆造**已存在的平台 chunk→候选管道 |
| L4 候选 | 上表；`StructuredDrugInstruction` 有 tenant/clinic/release/id/version/`sourceFileSha256`，**无** canonical `catalogKind+sourceId+versionId+contentSha256` | 见下 **权威 origin 解析 → 再 ADOPT∧eligible**；缺映射不可选 |
| 患者当次确认 / 签署 / 发药 | Medplum/既有写路径 | C **不授予**；键级 ADOPT ≠ 当次医嘱 ≠ 用例适用已证实 |

**权威 origin 解析（服务器侧，先于纳入门禁；禁止隐式映射）**

对每个拟可选西药候选（0480 绑定之后、selectable 之前，及 apply 对称再核）：

1. **解析 provenance origin**（仅信任服务器已载 release/instruction/权威映射行，不信任请求体自称）：  
   - `PLATFORM`：证据指向平台共享来源/产品说明书版本（须能得到完整纳入 tuple，见 §5.1.5）；或  
   - `CLINIC_PRIVATE_AUTHORIZED`：且 **仅** 落在既有 `canUseDrugInstructionSource` 已允许的许可/purpose 路径（上表）；或  
   - `ORIGIN_UNKNOWN` / 映射缺失 / 多行冲突 / 仅有 hash·药名·drugCode·title·域名等残缺线索 → **一律失败闭包**（typed abstention，候选不可选）。  
2. **禁止**：因「没有 platform keys」就默认诊所私有；禁止用 genericName/drugCode/latest/title/域名/`contentSha256` 或 `sourceFileSha256` **单独**自动绑定 origin 或版本。  
3. **PLATFORM** → 必须完整 tuple + §2 ADOPTED∧当前 `currentlyEligible`；失败不可选。  
4. **CLINIC_PRIVATE_AUTHORIZED** → **只保留**既有已授权 loader+0480+Safety 路径，**不新增**豁免、不放宽 `FIRST_PARTY_CLINIC_AUTHORED`。  
5. 映射未建立或冲突的候选保持 **disabled**；**domain/store primitive  alone ≠ 完整切片 C**（完整 C = origin 解析 + 映射权威存储 + L4 生成/apply 强制接线 + 适用性合同 §2.5）。

### 1.4 ADR-058 / ACI0481 切片 C 对合同的约束（摘要）

- 平台来源核验 ≠ 诊所临床纳入 ≠ 患者当次确认。  
- 无本诊所适用纳入、或缺原件/许可、证据冲突/过期/撤回 → **不得**标成可生成临床候选；手工接诊继续。  
- 一诊所纳入不覆盖另一诊所；新版本不自动继承。  
- 切片 C：在 **0480 证据绑定之上** 增加 ADOPTED∧当前 eligible/usable；结构化弃答；须新 exact 安全复核；A/B 软件 PASS ≠ 临床可用。

---

## 2. 最小服务器权威门禁（谓词）

### 2.1 输入（可信服务器上下文，禁止信任请求体租户）

- `tenantId`、`clinicId`（来自已鉴权 principal / membership）  
- `catalogKind` ∈ 已支持纳入枚举（A 三类 + `PLATFORM_PRODUCT_INSTRUCTION`）  
- `sourceId`、`versionId`、`contentSha256`（64 位小写 hex，与平台登记原文一致）  
- `now`（服务器时钟；可选注入仅测）

### 2.2 通过条件（PLATFORM 分支；全部满足）

前置：§1.3 origin 已解析为 `PLATFORM` 且权威映射给出完整 tuple（否则走 §2.3，不进入本款「通过」）。

1. 存在本 `tenantId+clinicId` 下该键的纳入行，且 `status === "ADOPTED"`（PENDING/REJECTED/REVOKED/缺行 → 失败）。  
2. 同事务（或同一次权威读路径）重算 **当前** 平台资格：  
   - 目录类：既有 `evaluateSelectedPlatformSourceForAdoption`  
   - 产品类：既有 `evaluateSelectedPlatformProductInstructionForAdoption`  
   - 要求 `platformGate.currentlyEligible === true`（与 `effectiveForClinic` 合取一致）。  
3. 映射/`contentSha256` 与纳入行及平台登记一致（失配 → hash 类弃答）。  
4. **不**因另一诊所 ADOPTED、**不**因旧版本 ADOPTED、**不**因平台 `ready`/`clinicallyUsable`/`reviewStatus` 单独为真而通过。  
5. **键级 ADOPT ≠ 患者/用例适用已证实** → 另须满足 §2.5；否则候选仍不可选。

### 2.3 失败闭包（typed abstention，禁止猜 fallback）

建议域内稳定码（命名可冻微调，语义不可弱化）：

| 条件 | 建议码族 |
|------|----------|
| origin 未知 / 映射缺失 / 映射冲突 | `CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED` / `…_MAPPING_MISSING` / `…_MAPPING_CONFLICT` |
| 缺行 / PENDING | `CLINIC_PLATFORM_ADOPTION_MISSING` / `…_NOT_ADOPTED` |
| REJECTED / REVOKED | `…_REJECTED` / `…_REVOKED` |
| 平台不可用/过期/撤回/许可不足 | 复用或映射既有 `PLATFORM_SOURCE_ADOPTION_*` / product gate abstention |
| kind/hash/version 不一致 | `…_KIND_MISMATCH` / `…_HASH_MISMATCH` / `…_VERSION_MISMATCH` |
| 适用性未权威建立 | `APPLICABILITY_NOT_ESTABLISHED`（§2.5） |
| 跨诊所 | 授权层 403；不得降级为「无纳入当通过」 |
| 纳入/映射 store 未配置 / 读失败 | 受影响 AI 生成/apply **关闭或弃答**；**禁止**内存权威回退；**禁止**无门禁继续产可选平台候选 |

失败效果：该候选 **不可选**（`selectable=false`；必要时 `instructionStatus`/finding 标明未建立）；**不得**改推其他版本或静默用 latest。

### 2.4 明确非门禁

- L0 浏览、纳入 UI、平台 call/overlay、手工病历/开方/Safety 手工路径。  
- ADOPT 动作本身仍不签署、不开方、不发药。  
- A/B 已接受的 pending 操作恢复 / CAS / 幂等 receipt **保持不动**。

### 2.5 适用性 `applicability`（F03 — 非键级自动通过）

- 纳入行上的 `applicability`：**医师手写审计上下文**（有界非空文本，A/B 已有）；**不是**机器已验证的患者/适应证/人群范围。  
- **禁止**：NLP/关键词猜测；因文本非空即推断「适用全部患者/全部适应证」；静默扩大范围；把面板普通保存当作临床确认。  
- **键级** `ADOPTED ∧ currentlyEligible` **不足以**使候选可选。在下列之一成立前，PLATFORM（及任何依赖诊所纳入范围的）候选必须 `selectable=false` 并带 `APPLICABILITY_NOT_ESTABLISHED`（或等价码）：  
  1. **后继结构化适用范围合同**（另工单）：例如显式编码的适应证系统+码集合 / 年龄或人群约束 / 排除条件，经合资格医师确认写入、服务器可确定性求值，且与当次确认诊断等权威输入匹配；或  
  2. **当次、针对该患者与该候选的授权确认证据**（既有临床确认动作路径，非 generic save）：留下 actor、时间、encounter/patient、候选/说明书身份与确认结果的可审计记录。  
- 未冻结上述（1）或（2）之前：**不得**自动启用「有 ADOPT 即可选」；真实临床政策未知一律 fail-closed。

---

## 3. 必须保留的边界（禁止顺带改义）

- **0480**：`bindWesternDrugCandidateToReviewedInstruction` 同版匹配与 NOT_ESTABLISHED 语义保留；C 门禁 **叠在绑定成功之后**（或 apply 再核），不得替换为「有 ADOPTED 即可换版」。  
- **Safety Engine**：仍为确定性规则层；C 不得用 LLM/采纳状态绕过 BLOCKED。  
- **来源/独审**：`knowledge-provenance` / `isClinicallyUsablePlatformInstruction` / `isReadyPlatformKnowledgeSource` **谓词字节语义不改**；禁止把 `reviewStatus`/`ready`/`clinicallyUsable` 解释成诊所 ADOPTED。  
- **医师权威 / 患者匹配 / 当次确认 / 审计**：既有授权与审计失败闭包保留。  
- **患者数据**：永不进入共享知识或纳入表。  
- **clinicalSuggestionsEnabled（纳入 API 投影）**：A/B 为恒 `false` 表示「纳入决策 ≠ 激活候选」。C **不得**仅因 ADOPT 把该字段当作全局临床开关而不做 §2 服务器核验；是否在投影中与 `effectiveForClinic` 对齐见开放问题 Q3。

---

## 4. 鲜活度 / TOCTOU / 读审计 / 缺库

| 主题 | 合同 |
|------|------|
| 鲜活资格 | 每次 L4 **生成**与 **apply** 均按 `now` 重算平台闸 + 读当前纳入状态；历史审计可保留「当时 ADOPTED」，但 `effectiveForClinic`/候选资格以当前为准 |
| TOCTOU | 生成时通过、apply 时撤回/过期/失配 → apply **失败闭包**（409/弃答码），不得沿用陈旧 selectable |
| 检索→使用 | 禁止在检索后另开「按 drugCode 取最新说明书」旁路（0480 已禁）；C 同样禁止「按 sourceId 取最新 version」 |
| 读审计 | 对临床门禁敏感读（按键查纳入+平台资格）应进入既有/加法审计策略；审计写失败 → 高风险正式动作失败闭包（与 AGENTS 一致） |
| 缺库 / store 未装配 | 与 A/B 一致：生产 503 / 候选 run 知识不可用弃答；**禁止**默认内存 store 作权威 |
| 跨服务 | 仅 Integration 内既有 port；前端不得持特权凭证直查平台库 |
| 新服务/DB/依赖 | 完整 C 接线需要 §5.1.5 权威映射存储（字段实测缺失）；禁止新顶层服务 |

政策歧义（不得发明临床政策）→ §8；**未决一律 fail-closed，不自动启用。**

---

## 5. 最小 exact 后继路径（Codex 冻结后业务才可实施）

### 5.1 建议放置（域 / 适配 / 路由）

1. **Domain（纯函数）**  
   - `clinic-platform-source-clinical-suggestion-gate.ts`（名称可冻微调）：纳入状态 + `platformGate` → allow | typed deny。  
   - **另** origin/mapping 解析纯函数：输入服务器已载 identity + 权威映射行 → `PLATFORM(tuple)` | `CLINIC_PRIVATE_AUTHORIZED` | deny codes；**无**名称/drugCode/latest/title/域名/hash-only 隐式绑定。  
   - 复用 A/B 闸与既有 `canUseDrugInstructionSource`；**不**复制或放宽许可/独审规则。

2. **Port / Store（加法读）**  
   - `resolveAdoptionClinicalGate`：按完整纳入键查行（非 `FOR UPDATE`）+ 重算平台闸。  
   - `resolveInstructionPlatformOriginMapping`（或等价）：按诊所 `releaseId`+`instructionId`（及 tenant/clinic）读 §5.1.5 映射；0 行 / >1 冲突 / 字段不全 → deny。  
   - **不**改 decide/CAS/receipt。

3. **Application 接线（完整 C 才算接通）**  
   - `WESTERN_DRUG`：0480 `CONFIRMED` → **强制** origin 解析 → PLATFORM 则 ADOPT∧eligible → §2.5 适用性 → 才可保持可选；任一步失败 → disabled + typed code。  
   - Apply **对称再核**（TOCTOU）。  
   - **禁止**「无平台键则跳过门禁、沿用旧可选行为」。  
   - 仅交付 gate primitive、未完成映射存储与 L4 强制接线、或 §2.5 未满足 → **不得宣称完整切片 C**；未映射候选保持不可选。  
   - **不**改 proposer 检索算法；**不**新建平台 chunk 摄取冒充映射。

4. **API / 弃答兼容**  
   - 候选级 findings / `selectable=false`；新增码列入候选或 run abstention 表；不破坏既有必选字段。  
   - 纳入 GET/POST 保持 A/B；ADOPT 响应 ≠ L4 启用收据。

5. **权威映射合同与最小加法存储（字段实测缺失 → 必需）**  
   - **现状**：`StructuredDrugInstruction` / release 行 **无** `catalogKind`、`sourceId`、`versionId`、平台 `contentSha256` tuple；禁止用 `sourceFileSha256` 单独当 tuple。  
   - **单一权威路径**：租户诊所作用域下，显式映射行（医师或受控导入确认写入，非隐式爬取）：  
     - 主键建议：`(tenant_id, clinic_id, knowledge_release_id, instruction_id)` →  
     - `(origin = PLATFORM | CLINIC_PRIVATE_AUTHORIZED, catalog_kind?, source_id?, version_id?, content_sha256?, mapping_revision, confirmed_by, confirmed_at, correlation_id)`  
     - `PLATFORM` 时四元组 **全部非空** 且通过既有平台登记核验；`CLINIC_PRIVATE_AUTHORIZED` 时必须仍满足 `canUseDrugInstructionSource`（不得写入该 origin 来「洗白」`FIRST_PARTY_CLINIC_AUTHORED` 西药 L4）。  
   - **加法迁移**：下一编号（预期 `0089_…`）只加映射表 + append-only 映射审计；**不改** 0081–0088 字节；无回填自动 ADOPTED/自动映射。  
   - **阶段依赖**：映射表未部署 / 行缺失 → 相关候选 `ORIGIN/MAPPING_*` 弃答且不可选；gate primitive 可先单测，但 **≠** 完整 C 上线。

6. **Rollout / 回滚（F02 — NON_NEGOTIABLE）**  
   - 一旦切片 C **管辖**某候选路径（L4 西药生成/apply 已接 origin+gate），feature flag / provider / 管理员开关 / 「卸门禁接线」：  
     - **允许**：关闭受影响的 **AI 候选生成与 apply**（整路径不可用或硬弃答）；手工病历/开方/L0/纳入浏览继续。  
     - **禁止**：关闭门禁后继续按 C 前逻辑产出或 apply **平台来源或 origin 未决** 的可选候选；禁止把 Pre-C 源码行为当作运行时旁路。  
   - Pre-C 提交仅作 **不可变历史证据**，不是许可的生产旁路。  
   - 回滚保留纳入/映射/审计行；不删平台来源与临床史。  
   - 软件 PASS ≠ 诊所临床启用批复 ≠ 全 V1。

### 5.2 明确不做（本切片）

- 不自动开通「无适用性合同也可选」或放宽 `canUseDrugInstructionSource`。  
- 不摄取平台全文进 chunk、不改 Medplum/ERP、不加新顶层服务。  
- 不弱化固定临床安全套件、不重放旧失败 run。  
- 不把 A/B/`clinicalSuggestionsEnabled:false` 历史行回填为已启用候选。  
- 不用 flag 保留「无 ADOPT∧eligible 的平台候选」。

---

## 6. 相称测试与证据（实施阶段；本设计 job 不执行）

| 类 | 要求 |
|----|------|
| Domain | ADOPTED∧eligible 通过；PENDING/REJECTED/REVOKED/缺行失败；hash/kind/version 失配失败；平台过期/撤回后失败 |
| Store/PG | 同诊所精确键；跨 clinic 不可见；读失败/缺表闭包；与 decide CAS 回归互不破坏 |
| L4 route | origin/映射缺失或冲突 → 不可选；PLATFORM 未纳入/失效 → 不可选；适用性未建立 → `APPLICABILITY_NOT_ESTABLISHED`；0480 同码不同版仍 NOT_ESTABLISHED；flag 关闭时生成/apply 不可用而非无门禁可选 |
| 不变式 | 手工 L0、`FIRST_PARTY_CLINIC_AUTHORED` 不新获西药 L4、无诊断弃答、Safety unavailable、既有负例；**固定临床安全套件**全绿 |
| 证据 | 必要真实 PG/HTTP；浏览器若涉 UI 门禁提示另单列；禁止削弱测试或旧失败 fixture 重放 |
| 独立核 | Codex 新 exact 受影响回归；A17/Home5/纳入 A/B 与 0480 binding 回归保留 |

---

## 7. 完成定义（仅设计）

- [x] 源码级 L4 / 0480 / adoption 边界已写明  
- [x] 最小门禁谓词与弃答闭包已写明  
- [x] 后继 exact 路径与禁止项已写明  
- [ ] **Codex 独立冻结**本文件（含开放问题裁决）  
- [ ] 另派业务 WorkItem（本 job 不做）  
- [ ] 临床启用 / 全 V1 签收（**不在本合同**）

---

## 8. 开放技术问题（安全冻结：未决 = 阻断启用，不默许宽松分支）

**Q1 — 权威 origin + 精确平台 tuple 映射（阻塞完整 C）** — **已收敛设计，待 Codex 冻结存储细节**  
- **事实**：无现成 instruction→`(catalogKind,sourceId,versionId,contentSha256)` 字段；缺 keys ≠ 私有。  
- **冻结候选（单一路径）**：§5.1.5 加法映射表 + 服务器强制 origin 解析；PLATFORM 必须完整 tuple；`CLINIC_PRIVATE_AUTHORIZED` 不得宽于 `canUseDrugInstructionSource`；无法建立 → typed abstention、候选 disabled。  
- **阻断**：无映射迁移/无 L4 强制接线 / 仍「无键跳过」→ **不得**标完整 C；**primitive-only 工单须显式降级命名**，且生产路径不得继续无门禁可选平台候选。  
- **仍须裁决（细节，非再开豁免）**：映射写入角色（仅 PHYSICIAN vs 受控导入+医师确认）、冲突修订 CAS、是否允许一 instruction 仅绑 PRODUCT 等。

**Q2 — L3**  
无独立 L3 路由。冻结：本切片管辖面 = L4 西药生成/apply + 共享 gate；真 L3 另工单且强制同 primitive。未建 L3 不得声称 L3 已门禁。

**Q3 — `clinicalSuggestionsEnabled` 投影**  
推荐维持纳入 API 恒 false（纳入≠启用）；**路由服务器门禁 + origin + §2.5 为 SoT**。若对齐 `effectiveForClinic`，须另兼容说明且仍不能单独使候选可选。

**Q4 — `applicability`（已改政策；残留依赖）**  
文本 = 人读审计，**不**机器通过。可选前必须 §2.5 结构化范围求值合同 **或** 当次授权确认证据；未落地前 PLATFORM 候选保持 `APPLICABILITY_NOT_ESTABLISHED` / disabled。  
**阻断**：结构化 schema 字段集、求值输入（诊断码等）权威来源、当次确认 API/审计事件名 — 另工单；**禁止**在未定时用 NLP 或「有字」启用。

**Q5 — TCM**  
默认 **本切片不启用** 方剂/草药平台纳入门禁新资格；未另冻结前 TCM 不因 C 获得新可选路径。是否后续强制目录 ADOPTED = 未决，fail-closed 不自动开。

**Q6 — ADR-058 落盘**  
权威已存在；clone 缺文件是否 sync docs = 文档工单，不阻塞门禁语义。

---

## 9. 一句话结论

完整切片 C = **服务器权威 origin 解析**（缺/冲突映射 fail-closed，绝不因无 keys 当私有豁免）+ **精确平台 tuple 映射存储** + **ADOPTED ∧ 当前 eligible** + **适用性未建立则 `APPLICABILITY_NOT_ESTABLISHED`**，强制接入 L4 生成/apply；flag/回滚只能关掉受影响 AI 路径，不能卸门禁后继续产可选平台候选；手工/L0 保留。`canUseDrugInstructionSource` 既有西药授权不放宽。**Primitive-only ≠ 完整 C；政策未决一律不自动启用。**
