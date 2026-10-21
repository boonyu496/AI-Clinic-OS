# ACI0485：切片 C 临床资格门禁 — 实施范围合同（设计冻结候选）

cursor@host | 2026-10-21 | `DRAFT_DESIGN_ONLY` / `READY_FOR_CODEX_FREEZE`。  
Parent exact `f69954f237bca050871f04ac51a29d6f07ab873a`；0484 新独立 VR048403 软件切片 B 限定 PASS，新 123/types/lint/format 通过。  
**本文件不是业务实现、不是临床启用、不是全 V1/诊所签收。** Codex 独立冻结本范围后，方可另派业务 WorkItem。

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
| 迁移 | `0087_clinic_platform_source_adoption.sql`；`0088_clinic_platform_product_instruction_adoption.sql` | A/B 已落；**切片 C 默认不新表**（除非 §5/开放问题证明映射缺口） |

### 1.3 明确区分（禁止混称）

| 能力 | 现状 | 与切片 C |
|------|------|----------|
| L0 目录/药品元数据浏览 | `GET /v1/knowledge/sources`、`platform-drug-references*`、纳入列表 | **不依赖** ADOPTED；C 不得改为依赖 |
| Platform call / overlay | ADR-056 路径；纳入 ≠ call | C **不改** call 成功语义 |
| 诊所已审说明书 loader | `loadClinicReviewed*` | C **不得**弱化独审/provenance；**不得**把 `reviewStatus`/`ready`/`clinicallyUsable` 改义为 ADOPTED |
| 平台 chunk 摄取进 retrieval | ACI0481 已记：**尚未**进入 `knowledge-retrieval` chunk / `loadClinicReviewed*` | C **禁止臆造**已存在的平台 chunk→候选管道 |
| L4 候选 | 上表 | C 在此之上加「本诊所 ADOPTED ∧ 平台当前 eligible」**仅当**候选证据可解析到纳入键（见开放问题 Q1） |
| 患者当次确认 / 签署 / 发药 | Medplum/既有写路径 | C **不授予**；纳入成功 ≠ 当次医嘱 |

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

### 2.2 通过条件（全部满足）

1. 存在本 `tenantId+clinicId` 下该键的纳入行，且 `status === "ADOPTED"`（PENDING/REJECTED/REVOKED/缺行 → 失败）。  
2. 同事务（或同一次权威读路径）重算 **当前** 平台资格：  
   - 目录类：既有 `evaluateSelectedPlatformSourceForAdoption`（ready/conflict/expiry/synthetic/hash/kind…）  
   - 产品类：既有 `evaluateSelectedPlatformProductInstructionForAdoption`（含 clinically usable / eligibility 事件）  
   - 要求 `platformGate.currentlyEligible === true`（与 `effectiveForClinic` 合取语义一致）。  
3. 请求/证据中的 `contentSha256` 与纳入行及平台登记一致（失配 → hash 类弃答）。  
4. **不**因另一诊所 ADOPTED、**不**因旧版本 ADOPTED、**不**因平台 `ready`/`clinicallyUsable`/`reviewStatus` 单独为真而通过。

### 2.3 失败闭包（typed abstention，禁止猜 fallback）

建议域内稳定码（命名可在冻结时微调，语义不可弱化），例如：

| 条件 | 建议码族 |
|------|----------|
| 缺行 / PENDING | `CLINIC_PLATFORM_ADOPTION_MISSING` / `…_NOT_ADOPTED` |
| REJECTED / REVOKED | `…_REJECTED` / `…_REVOKED` |
| 平台不可用/过期/撤回/许可不足 | 复用或映射既有 `PLATFORM_SOURCE_ADOPTION_*` / product gate abstention |
| kind/hash/version 不一致 | `…_KIND_MISMATCH` / `…_HASH_MISMATCH` / `…_VERSION_MISMATCH` |
| 跨诊所 | 授权层 403；不得降级为「无纳入当通过」 |
| 纳入 store 未配置 / 读失败 | 503 或 run 级知识降级弃答；**禁止**内存权威回退 |

失败效果：该候选 **不可选**（`selectable=false` 且/或 `instructionStatus`/`新字段` 标明未建立临床资格）；必要时整次 run 弃答。**不得**改推其他版本或静默用 latest。

### 2.4 明确非门禁

- L0 浏览、纳入 UI、平台 call/overlay、手工病历/开方/Safety 手工路径。  
- ADOPT 动作本身仍不签署、不开方、不发药。  
- A/B 已接受的 pending 操作恢复 / CAS / 幂等 receipt **保持不动**。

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
| 新服务/DB/依赖 | 默认 **无**；仅当 Q1 证明缺映射且 Codex 冻结批准后，才允许 **下一编号加法迁移** |

政策歧义（不得发明临床政策）→ §8 开放问题。

---

## 5. 最小 exact 后继路径（Codex 冻结后业务才可实施）

### 5.1 建议放置（域 / 适配 / 路由）

1. **Domain（纯函数）**  
   - 新文件建议：`services/integration/src/domain/clinic-platform-source-clinical-suggestion-gate.ts`（名称可冻微调）  
   - 输入：纳入状态快照 + 已算好的 `ClinicPlatformSourceAdoptionPlatformGate`  
   - 输出：`{ ok: true } | { ok: false, code, message }`  
   - 复用 A/B 闸函数，**不**复制许可/独审规则。

2. **Port / Store（加法读）**  
   - 在 `ClinicPlatformSourceAdoptionStore` **加法**只读方法（例：`resolveAdoptionClinicalGate`）：按完整键查纳入行（**非** `FOR UPDATE`）+ 同路径重算平台闸。  
   - 实现落在既有 `clinic-platform-source-adoption-store.ts`；缺关系 → typed unavailable。  
   - **不**改 decide/CAS/receipt 历史语义。

3. **Application 接线**  
   - 在 `medication-candidates` 生成富化循环中：`WESTERN_DRUG` 于 `bindWesternDrugCandidateToReviewedInstruction` **CONFIRMED 之后**，若证据可解析出纳入键 → 调门禁；失败则不可选 / NOT_ESTABLISHED 类结果。  
   - Apply 路径对称再核。  
   - **不**改 proposer 内部检索算法；**不**新建 retrieval chunk 摄取。

4. **API / 弃答兼容**  
   - 优先扩展既有候选 item 字段或 findings（保持 run envelope）；新增 abstention code 须列入 `medicationCandidateAbstentionCodes` 或候选级 code，**不**打破既有客户端必选字段。  
   - 纳入 GET/POST 契约保持 A/B；不把 ADOPT 响应当作 L4 启用收据。

5. **迁移**  
   - **默认无新迁移**（0087/0088 已够存纳入）。  
   - 仅当开放问题 Q1 结论为「诊所说明书 ↔ 平台纳入键」缺少权威列/映射表时，才允许 **0089+** 加法迁移；禁止改写 0081–0088 字节。

6. **Rollout / 回滚**  
   - 默认：门禁以 feature 装配或「证据含平台键才检查」方式引入；未接线前行为与 C 前一致。  
   - 回滚：卸 L4 门禁接线 / 停新投影；**保留**纳入与审计行；不删平台来源与临床史。  
   - 软件门禁 PASS ≠ 诊所临床启用批复 ≠ 全 V1。

### 5.2 明确不做（本切片）

- 不自动开通临床门禁开关给所有租户生产流量而不经冻结与安全复核。  
- 不摄取平台全文进 chunk、不改 Medplum/ERP、不加新顶层服务。  
- 不弱化固定临床安全套件、不重放旧失败 run。  
- 不把 A/B/`clinicalSuggestionsEnabled:false` 历史行回填为已启用候选。

---

## 6. 相称测试与证据（实施阶段；本设计 job 不执行）

| 类 | 要求 |
|----|------|
| Domain | ADOPTED∧eligible 通过；PENDING/REJECTED/REVOKED/缺行失败；hash/kind/version 失配失败；平台过期/撤回后失败 |
| Store/PG | 同诊所精确键；跨 clinic 不可见；读失败/缺表闭包；与 decide CAS 回归互不破坏 |
| L4 route | 绑定成功但未纳入 → 不可选；纳入后平台失效 → 生成/apply 失败；0480 同码不同版仍 NOT_ESTABLISHED |
| 不变式 | 手工 L0、无诊断弃答、Safety unavailable、既有负例；**固定临床安全套件**全绿 |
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

## 8. 开放技术问题（须 Codex/owner 裁决后再编码）

**Q1 — 纳入键如何从现有 L4 证据得到？（阻塞主路径）**  
现状：L4 西药证据键为诊所 catalog 的 `instructionId` / `releaseId` / `versionLabel` / `drugCode` / `sourceFileSha256`（0480）；纳入键为 `catalogKind+sourceId+versionId+contentSha256`。二者 **无已实现权威映射**，平台元数据也 **未** 进入 `loadClinicReviewed*` / retrieval chunk。  

备选（不得并存默许）：  
- **A**：C 仅当证据显式携带平台纳入键（或可证明的一对一 provenance）时施门禁；纯诊所私有已审说明书维持 0480+独审，不强制平台 ADOPTED（须书面确认与 ADR-058「无纳入不标临床候选」的适用范围）。  
- **B**：先加法迁移/映射表，把已审说明书绑定到平台版本键后，再对所有西药候选强制门禁。  
- **C**：在平台 chunk/说明书进入 retrieval 之前，C **只交付** domain+store 门禁 primitive 与单测，**暂不**改 medication-candidates 行为（与 ACI0481「接通 proposer」字面有张力，须显式降级范围）。

**Q2 — L3**  
无独立 L3 路由。冻结时应写明：C 范围 = L4 用药候选 + 共享 primitive；真 L3 另工单但强制复用同一 gate。

**Q3 — `clinicalSuggestionsEnabled` 投影**  
保持恒 false（纳入≠启用）vs 与 `effectiveForClinic` 对齐作「该版本可供候选核验」信号。推荐：**路由服务器门禁为 SoT**；投影变更另作兼容说明，避免客户端误判「已全局开候选」。

**Q4 — 适用性范围 `applicability` 文本**  
是否参与机器门禁，还是仅人读？默认 **不** 做 NLP 门禁；缺省「有 ADOPTED 即键级通过」。

**Q5 — 中药方剂 / 草药候选**  
是否同切片要求平台目录 ADOPTED？现状 L4 TCM 走 clinic formula/herb loader，与产品说明书纳入不等价。默认：**本切片先西药+可解析平台键**；TCM 另裁决。

**Q6 — ADR-058 落盘路径**  
主树/job 快照权威已确认存在；本 clone `docs/adr/` 可能缺文件。业务工单是否需把 ADR-058 同步进 docs（**非本设计文件任务**）。

---

## 9. 一句话结论

切片 C 应在 **不改 A/B 纳入历史与 0480 同版绑定** 的前提下，新增 **服务器权威「ADOPTED ∧ 当前平台 eligible」门禁 primitive**，并仅在证据能解析到纳入键时接入现有 L4 `medication-candidates` 生成/apply；**禁止**臆造平台 chunk API、禁止纳入即签署/开方、禁止缺库内存权威。**Q1 未裁决前不得开工业务接线。**
