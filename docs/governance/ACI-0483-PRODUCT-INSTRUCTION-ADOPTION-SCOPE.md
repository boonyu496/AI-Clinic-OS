# ACI0483：W12 药品说明书诊所纳入切片 B — 最小代码依据合同

cursor@host | 2026-10-21 | DRAFT_DESIGN_ONLY / READY_FOR_CODEX_FREEZE。  
Parent exact `792aa9fac17011aa774f92a147a7d5b35b6fcd33`；工程候选 `E:/Clinic-Work/candidates/aci0480-w13-instruction-binding`。  
映射 V1 W12/REQ-W12/KNOW-01/G1-03-A 切片 B；后继 ACI0481 §3、ACI0482 共享纳入 primitive。  
**本文件仅为实施合同；Codex 核源码冻结前禁止业务编码。** 已有 A（ACI0482）frozen 保持不可变；本轮是独立 B 设计，不是 A 返修。

---

## 0. 设计边界（本轮）

- **唯一允许写入**：本文件。
- **禁止**：业务代码、迁移、旧文档、AI-ONDUTY/AI-HANDOFF、`.agents`/`.cursor`、测试/install/type/build/git/SQL/HTTP/服务。
- **A 保持不可变**：`0081–0087` 字节、已接受 source/catalog validators、切片 A 既有 exact FAIL/PASS 与测试语义不得静默改写。
- **无 L3/L4**：切片 B 全程 `clinicalSuggestionsEnabled: false`；不接通 proposer/retrieval clinical gate（留给切片 C）。

---

## 1. 源码核验结论（字段/接口，非猜测）

### 1.1 平台药品身份与版本（canonical）

| SQL / 领域 | 实际标识 | 说明 |
| --- | --- | --- |
| `platform_drug_reference`（0081） | `reference_id` PK；`approval_number` UNIQUE；身份字段 + 可选 `content_sha256` | **无** tenant/clinic/patient；身份行可无正文 |
| `platform_drug_instruction_version`（0083+0085） | `version_id` PK；`reference_id` FK；`content_sha256` NOT NULL；`UNIQUE(reference_id, version_label)`、`UNIQUE(reference_id, content_sha256)`；`source_kind` 含 `PRODUCT_INSTRUCTION`；`license_scope`/`license_reference`（0085） | **不可变**版本行；原文 hash 在此 |
| `platform_drug_instruction_eligibility_event`（0084） | `version_id` + `event_kind∈{REVOKED,LICENSE_INVALIDATED,SUPERSEDED}` + `effective_at` | append-only；读者按时间重算 |
| Domain | `PlatformDrugReference.referenceId`；版本经 store 装入同一结构的 `versionLabel`/`contentSha256`/许可/审查/发布字段；`currentlyEligible?: boolean` | `normalizePlatformDrugReference` / `usabilityInputFromPlatformReference` |
| 当前有效性 | `isPlatformInstructionCurrentlyEligible(events, nowIso)`（`platform-knowledge-scope.ts`） | 任一已生效撤销类事件 → false |
| 临床可用 | `isClinicallyUsablePlatformInstruction(input)` | 要求 `PRODUCT_INSTRUCTION` + `ACTIVE` + `APPROVED` + `AUTHORIZED` + `PLATFORM_SHARED`+`FIRST_PARTY_LICENSED`+licenseReference + 非空正文与 **UTF8 原文 hash 匹配** + 中立身份 + 非 synthetic URI + 独立 review + `currentlyEligible!==false` + `validUntil` |
| Call 投影 | `publicPlatformDrugReferenceProjection` → `clinicallyUsable` / 条件带 `instructionText` | **不得**改 call/overlay 语义 |
| Call 记录 | `platform_drug_reference_read`：`version_id`、`pinned_content_sha256`、`clinically_usable` | 就诊上下文；≠ 诊所纳入 |
| Overlay | `clinic_drug_regimen_overlay` 按 `(tenant,clinic,reference_id)` | 诊所私有用法；不写回平台 |

**纳入键映射（切片 B 强制）**

```text
catalogKind     = PLATFORM_PRODUCT_INSTRUCTION
sourceId        = platform_drug_reference.reference_id
                  (= PlatformDrugReference.referenceId)
versionId       = platform_drug_instruction_version.version_id
contentSha256   = platform_drug_instruction_version.content_sha256
                  （禁止用身份行可空 content_sha256 冒充版本 hash）
```

Call 的 `pinnedContentSha256`/`versionId` 仅作对照证据；纳入决策**不**创建 call，**不**要求 `encounterId`。

### 1.2 三类目录 ready（切片 A，对照保留）

| 项 | 实际 |
| --- | --- |
| 表 | `platform_knowledge_source_version` + `platform_knowledge_source_invalidation_event`（0086） |
| 谓词 | `isReadyPlatformKnowledgeSource` / `evaluatePlatformKnowledgeSourceCatalog` |
| 纳入评估 | `evaluateSelectedPlatformSourceForAdoption`（`clinic-platform-source-adoption.ts`） |
| **不是** | 药品说明书通路；不得用于 `PLATFORM_PRODUCT_INSTRUCTION` |

`ready`（目录）与 `clinicallyUsable`（药品版本）**语义分立**；B 不得把 ready 改义为 clinicallyUsable，也不得把 clinicallyUsable 改义为 ADOPTED。

### 1.3 共享纳入 primitive（ACI0482 已落地，B 后继挂接）

| 层 | 实际路径 |
| --- | --- |
| Domain | `services/integration/src/domain/clinic-platform-source-adoption.ts` |
| Port | `.../ports/clinic-platform-source-adoption-store.ts` |
| SQL | `.../database/clinic-platform-source-adoption-store.ts`；迁移 `0087_clinic_platform_source_adoption.sql` |
| Routes | `.../routes/clinic-platform-source-adoptions.ts` → `GET|POST /v1/clinic/platform-source-adoptions` |
| Auth | `PLATFORM_SOURCE_ADOPTION_READ` / `_DECIDE`：DOCTOR + 同租户诊所 **PHYSICIAN** + `PractitionerRole/…`（`trustedPhysicianReference`） |
| UI | `KnowledgeSourcesPanel.tsx` + `clinic-api.ts` 的 list/decide；**仅**映射 `PHARMACOPOEIA|OFFICIAL_GUIDANCE|CLASSIC` |

**A 对产品说明书的现状拒绝**

- Domain：`unsupportedClinicPlatformSourceAdoptionCatalogKinds = ["PLATFORM_PRODUCT_INSTRUCTION"]` → `PLATFORM_SOURCE_ADOPTION_UNSUPPORTED_KIND`
- SQL CHECK（0087）：`catalog_kind IN (PLATFORM_PHARMACOPOEIA, PLATFORM_OFFICIAL_GUIDANCE, PLATFORM_CLASSIC)` — **无** PRODUCT
- UI `ClinicPlatformSourceAdoptionCatalogKind` 联合类型同样不含 PRODUCT
- Store 闸门只读 `platform_knowledge_source_version`（SAVEPOINT 防 42P01 中止外层事务）

**状态机 / CAS / 幂等（须原样延续）**

- 状态：`PENDING|ADOPTED|REJECTED|REVOKED`；缺行 = PENDING revision 0
- 转移：PENDING→ADOPTED|REJECTED；ADOPTED→REVOKED；REJECTED|REVOKED→ADOPTED 须重新医师确认 + 平台 eligible；已 ADOPTED 不可二次 ADOPT
- CAS：`expectedStatus` + `expectedRevision`；冲突 `PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT` → HTTP 409
- 同事务：决策行 + append-only audit + operation receipt；审计失败 fail-closed
- 幂等：`(tenant,clinic,operation_id,action)` + **actor_id + payload_hash**；异载荷/异 actor → conflict 非 replay
- Replay：返回原 `decisionReceipt`，并**重新计算**当前 revision/status + 新鲜平台闸门；历史 ADOPTED 在平台失效后 `effectiveForClinic=false`
- 撤回：REJECT/REVOKE **忽略**平台 ineligible；ADOPT 在平台 unavailable 时拒；catalog 读用 SAVEPOINT，避免外层 PG 事务 aborted
- `clinicalSuggestionsEnabled` 恒 `false`
- 未知提交：`PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN`；非权威错误后 **operation identity 不可变**（同 Idempotency-Key + 原 payload）

### 1.4 Call / Overlay API（B 只读依赖，禁止改行为）

- `GET /v1/platform-drug-references`（`KNOWLEDGE_RELEASE_READ`）
- `POST /v1/platform-drug-references/:referenceId/calls`（就诊 + 可信医师）
- `PUT|GET .../clinic-regimen`（诊所 overlay）
- Port：`PlatformDrugReferenceStore.list|recordCall|saveOverlay|readOverlay`

纳入 ≠ call ≠ overlay ≠ 患者当次确认 ≠ Safety/开方确认 ≠ ERP/FHIR 事实。

### 1.5 UI 可复用边界（以源码为准）

- **可复用模式**：`KnowledgeSourcesPanel` 的显式按钮决策、idempotency 未决锁、409 重载、503 降级文案、双栏「平台状态 vs 本诊所纳入」。
- **不可假装已有药房 UI**：`apps/doctor-web` **无** platform-drug-references 列表/call 面板接线；不得把 PRODUCT 硬塞进 `platformSources`（目录）列表。
- **L0**：既有 `GET /v1/knowledge/sources` 与（若装配）`GET /v1/platform-drug-references` 浏览不依赖 ADOPTED；纳入读失败不得阻断手工接诊。

### 1.6 ADR 引用说明

仓库 **无** `docs/adr/ADR-058-*.md` 文件。ACI0481/0482 文内「ADR058」指向尚未落盘编号；本切片绑定已存在的 **ADR-056**（平台药品参考调用）与 **ADR-057**（平台/诊所知识归属）+ ACI0481 §3 切片 B。Codex 冻结时确认是否另建 ADR-058 或仅引用 056/057（见开放问题）。

---

## 2. 切片 B 目标（最小闭环）

诊所合资格医师对**一个**已登记的平台产品说明书版本（`referenceId`+`versionId`+版本 `contentSha256`）执行 ADOPT/REJECT/REVOKE；列表可见；审计可查；与 call/overlay 并存且语义分立；手工病历/开方/L0 不因纳入失败而阻断。

**明确不做**

- 不改 `isClinicallyUsablePlatformInstruction` / `isReadyPlatformKnowledgeSource` / call/overlay 判定与路由行为
- 不激活 L3/L4；`clinicalSuggestionsEnabled` 保持 false
- 不写 Medplum/ERP；不把租户私有数据写入平台表；不编造许可或医师批准
- 不回填历史 ADOPTED；不改 0480 证据绑定；不改 `clinic-reviewed-drug-instructions` clinical loader（切片 C）

---

## 3. 受控后继：扩展共享 primitive（禁止静默改 frozen）

### 3.1 原则

- **不改** `0081–0087` 文件字节；**加法**下一编号迁移（预期 `0088_…sql`）。
- **不静默编辑**已接受 source validators（`platform-knowledge-scope` / `platform-knowledge-source` / `platform-drug-reference` 谓词语义）。
- 通过**显式治理后继**：在共享 adoption 状态机/CAS/幂等/审计之上，增加 PRODUCT 分支的平台闸门加载与评估；A 三类目录路径行为回归保持 PASS。

### 3.2 Domain 后继形状

1. 将 `PLATFORM_PRODUCT_INSTRUCTION` 从「unsupported」升为 **supported catalogKind**（与 ACI0481 枚举一致）。
2. **新增**专用评估函数（建议独立文件，避免搅乱 A 的 catalog 评估）：

```text
evaluateSelectedPlatformProductInstructionForAdoption({
  referenceId, versionId, contentSha256,
  identity, versionRow, eligibilityEvents, now
}) → ClinicPlatformSourceAdoptionPlatformGate
```

规范：

- 缺 identity/version → missing / not-configured
- `version.source_kind !== PRODUCT_INSTRUCTION` → kind-mismatch
- `version.content_sha256 !== 请求 contentSha256` → hash-mismatch
- `isPlatformInstructionCurrentlyEligible(events, now)=false` → currentlyEligible=false（revoked/expired-class）
- 组装 `NormalizedPlatformDrugReference` 后调用 **既有** `isClinicallyUsablePlatformInstruction`；ADOPT 仅当 clinically usable
- **Gate 字段语义**：
  - `currentlyEligible`：本版本当前是否满足「可纳入的平台侧条件」（= clinically usable 结果；已含 eligibility）
  - `ready`：**恒 false**（保留目录 ready 语义，产品通路不宣称 catalog ready）
  - `catalogState`：复用既有枚举字面量表达 mismatch/insufficient/unavailable/ready（此处 ready 仅表示闸门通过，见开放问题）
- REJECT/REVOKE：**不**要求 clinically usable（延续 A `applyAdoptionDecision`）

3. 复用既有：`validateAdoptionDecisionInput`（去掉 PRODUCT unsupported）、`nextAdoptionStatus`、`assertCasMatch`、`applyAdoptionDecision`、`projectPublicAdoption`、`hashClinicPlatformSourceAdoptionPayload`。

### 3.3 Store 后继

在 `PostgresClinicPlatformSourceAdoptionStore`（或薄包装）内：

- 当 `catalogKind === PLATFORM_PRODUCT_INSTRUCTION`：事务内读  
  `platform_drug_reference` + `platform_drug_instruction_version`（按 version_id）+ `platform_drug_instruction_eligibility_event`  
  **SAVEPOINT** 包装（镜像 `tryLoadPlatformCatalogRecords`），表缺失 → unavailable，**不** abort 外层；ADOPT fail-closed；REJECT/REVOKE 仍可写。
- 三类目录 kind：继续走现有 catalog 加载与 `evaluateSelectedPlatformSourceForAdoption`（行为不变）。
- 决策/审计/回执表仍用 `clinic_platform_source_adoption*`（0087 表）；仅扩展允许的 `catalog_kind`。

### 3.4 API / 权限 / 兼容

- **同一** `GET|POST /v1/clinic/platform-source-adoptions`；body 增加允许 `catalogKind=PLATFORM_PRODUCT_INSTRUCTION`。
- Body 字段保持 A 合同：`sourceId,versionId,contentSha256,decision,expectedStatus,expectedRevision,applicability,decisionNote?` + header `Idempotency-Key` / 相关 correlation。
- **无**请求体 actor/practitioner/tenant 权威；医师仅 `trustedPhysicianReference`。
- 权限动作 **不新增**（续用 READ/DECIDE）；跨诊所/无资质 → 403；CAS → 409；未装配/缺迁移 → 503；平台不可用拒 ADOPT → 结构化 4xx；OUTCOME_UNKNOWN 保持。
- `GET /v1/platform-drug-references*` 与 knowledge sources 契约不变；可选后续只读旁挂 adoption（可忽略字段），非本切片必做。

### 3.5 迁移 0088（加法；exact 约束扩展）

**必须扩展的约束**

```sql
-- 0087 现状（不可改文件）：
CHECK (catalog_kind IN (
  'PLATFORM_PHARMACOPOEIA',
  'PLATFORM_OFFICIAL_GUIDANCE',
  'PLATFORM_CLASSIC'
))
```

0088：`DROP CONSTRAINT clinic_platform_source_adoption_catalog_kind_chk` 后 `ADD` 含  
`'PLATFORM_PRODUCT_INSTRUCTION'`。  
audit 表无同名 CHECK 则无需改；若实现时为 audit 加了同类 CHECK，对称扩展。

**数据影响**

- 无 ADOPT backfill；既有行不变；新产品键缺省仍逻辑 PENDING/revision0
- 不改平台版本/eligibility/call/overlay 历史

**回滚**

- 停 PRODUCT UI/路由分支与装配；将 CHECK 恢复为三值（仅当无 PRODUCT 行或先迁移走）
- **保留** adoption / audit / receipt 行；禁止删平台版本与临床史

### 3.6 UI：薄类型适配 + 最小文件集

因无现成药房 source UI，切片 B：

1. 扩展 `clinic-api.ts` 联合类型与（可选）`mapReferenceToProductAdoptionKey`
2. **新建**最小面板（建议名）`PlatformProductInstructionAdoptionPanel.tsx`（+test）：  
   - L0：调用既有 list references API（若 store 未装配则明示不可用，不伪造）  
   - 展示 identity + 所选 versionId/hash/`clinicallyUsable`（来自公开投影）与本诊所 adoption status/revision  
   - 显式 ADOPT/REJECT/REVOKE；文案声明非签署/开方/非启用候选推荐  
   - 复用 A 的 idempotency 未决锁、双提交禁用、409/503 行为
3. 在 `DoctorTodayHome.tsx`（或现行知识区挂载点）**最小接线**一处；不新建设计系统
4. **不修改** `KnowledgeSourcesPanel` 的目录语义（除非 Codex 冻结时明确允许只加「非目录」入口链接）

---

## 4. 允许修改路径（Codex 冻结后业务工单；本设计轮禁止动）

**新增**

- `services/integration/migrations/0088_clinic_platform_product_instruction_adoption.sql`（+ rollback 注释）
- `services/integration/src/domain/clinic-platform-product-instruction-adoption.ts`（+test）— PRODUCT 闸门
- `apps/doctor-web/src/workspace/PlatformProductInstructionAdoptionPanel.tsx`（+test）
- 本文件冻结修订（仅治理）

**可触改（最小）**

- `clinic-platform-source-adoption.ts` — 支持 PRODUCT kind；分支到新评估函数；**保留** A catalog 评估
- `clinic-platform-source-adoption-store.ts`（+unit/pg）— PRODUCT 加载 SAVEPOINT 分支
- `in-memory-clinic-platform-source-adoption-store.ts` — 测用
- `routes/clinic-platform-source-adoptions.ts`（+test）— 接受 PRODUCT
- `apps/doctor-web/src/api/clinic-api.ts` — 类型与客户端
- `DoctorTodayHome.tsx` — 挂载
- 若类型收窄需要：`ports/clinic-platform-source-adoption-store.ts` 注释/类型别名（无行为分叉则可不改）

**禁止改**

- `0081–0087` 任意字节；`platform-knowledge-scope` / `platform-knowledge-source` / `platform-drug-reference` **谓词语义**；call/overlay 路由成功路径；0480 binding；AI 锁/交接；受保护 prior owner hash 所指冻结件在「未另发工单」前

---

## 5. 相称测试（B；旧 A exact 不可变）

| 层 | 必测 |
| --- | --- |
| Domain | PRODUCT 键映射；clinicallyUsable≠ADOPTED；ready 不冒充；缺 hash/kind/version 冲突；eligibility 撤销后拒 ADOPT；REJECT/REVOKE 在 ineligible 下仍可；CAS/ABA |
| Store/PG | 同事务审计+回执；幂等 replay；actor/payload conflict；平台表 SAVEPOINT unavailable 下撤回成功、ADOPT 失败且事务可提交；跨 tenant/clinic 隔离；重启可读 |
| Route | 无 PHYSICIAN/护士/错诊所 → 403；缺 idempotency；审计失败 fail-closed；OUTCOME_UNKNOWN；PRODUCT 与 catalog 过滤 |
| UI | 显式决策；双提交锁；未知 operation 身份保持；503 仍可 L0/手工；不宣称 L3/L4 |
| 负向 | 源/version/hash/kind 冲突；过期/撤销后 replay 的 effectiveForClinic=false；未知 commit 后 403/409；合成/许可不足不得 ADOPT（不伪造许可） |

A 既有 FAIL/PASS fixture **不得**改写凑绿。合成夹具须 `isSyntheticTestOnly` 或明确测试标记；不得标真实许可。

---

## 6. 所有权与安全边界

| 层 | 职责 |
| --- | --- |
| 平台 | 出处/版本/raw hash/许可/完整性/eligibility 事件（0478/056/057） |
| 诊所 | 对本诊所该版本的纳入决策（本切片） |
| 患者当次 | 仍须单独确认；非本切片 |
| Medplum / ERP | 临床事实 / 经营库存 — 不写入 |

租户私有补充、包装/拆零、处方与 Safety 结论不得升格为平台内容。

---

## 7. 完成定义（切片 B）

独立复核证明：PRODUCT 纳入闭环 + 上表测试 + A 回归未破坏，方可称切片 B `IMPLEMENTED`/`TESTED`（以证据为准）。**不得**据此声称 W12 整卡、切片 C 临床候选门禁或 PRODUCTION-READY。

下一动作：Codex 核本文件与 parent exact 源码 → 冻结 → 另发业务实施工单（Cursor）；主树交接由 Codex 负责。

---

## 8. 供 Codex 冻结的开放技术问题

1. **ADR-058**：仓库无文件；冻结声明绑定 ADR-056/057 是否足够，或需另增 ADR-058 空壳/指针？
2. **`platformGate.catalogState="ready"`**：PRODUCT 通路在 clinically usable 时是否允许该字面量，同时强制 `ready:false`？或改用仅 `currentlyEligible` 避免歧义？
3. **多版本**：同一 `reference_id` 多 `version_id` 时，列表 UI 默认展示哪一版（最新 `created_at` / 仅 ACTIVE / 强制医师自选）？合同要求决策必须带显式 versionId+hash。
4. **Store 结构**：在现有 `PostgresClinicPlatformSourceAdoptionStore` 内分支 vs 提取 `loadPlatformProductInstructionForAdoption` 私有模块 — 偏好最小 diff 还是隔离测试？
5. **UI 挂载点**：`DoctorTodayHome` 并列挂新面板 vs 仅从知识区链入；是否允许 `KnowledgeSourcesPanel` 增加非功能「说明书纳入」导航锚点？
6. **身份行 `content_sha256`**：确认实现与测试一律以**版本行** hash 为准；身份行 NULL 不得阻断已有 clinically usable 版本的纳入。
7. **0088 回滚策略**：共享环境若已写入 PRODUCT 行，CHECK 回退前是否要求先逻辑封存而非 DELETE（倾向：保留行，仅停入口）？
8. **List API**：无决策行时是否像 A UI 本地合成 PENDING，还是仅返回已持久化行（A 面板对目录源本地 defaultPending）？PRODUCT 应对齐同一 UX。

---

## 9. 一页核对表（冻结用）

| 项 | 合同值 |
| --- | --- |
| Kind | `PLATFORM_PRODUCT_INSTRUCTION` |
| Keys | `referenceId`→sourceId；`version_id`→versionId；版本 `content_sha256` |
| ADOPT 闸门 | 既有 `isClinicallyUsablePlatformInstruction` + 新鲜 eligibility |
| 失效投影 | 历史可 ADOPTED；`effectiveForClinic=false`；suggestions 仍 false |
| 撤回 | 平台 unavailable 可 REJECT/REVOKE；SAVEPOINT；无 aborted 外层事务 |
| 迁移 | 加法 0088 扩展 catalog_kind CHECK；无 ADOPT backfill |
| API | 同路径扩展 kind；同 CAS/幂等/审计 |
| UI | 新薄面板 + clinic-api；不复用虚构药房页；不破坏目录 Panel |
| 非目标 | L3/L4、call/overlay 改义、Medplum/ERP、租户数据上台、伪造许可 |
