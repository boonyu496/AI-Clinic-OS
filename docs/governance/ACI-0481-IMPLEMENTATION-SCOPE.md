# ACI0481：来源核验与诊所临床纳入 — 最小实施合同

cursor@host | 2026-10-21 | DRAFT / READY_FOR_CODEX_FREEZE。映射 V1 W12/REQ-W12/KNOW-01/G1-03-A；承接 ADR-058、`owner-direction`、`contract.md`。source `409880174d54b9217e923c2c7489bdca1af2fad9`。本文件仅冻结范围；**Codex 冻结前禁止业务编码与临床门禁开通**。不改 0480 证据绑定，不重写 0478/0479 语义。

## 1. 已核实现状（不得静默改义）

| 通路 | 关键实现 | 已证明含义 | **不是** |
| --- | --- | --- | --- |
| 平台药品原文/版本 | `domain/platform-drug-reference.ts`、`isClinicallyUsablePlatformInstruction`（`platform-knowledge-scope.ts`）、`PostgresPlatformDrugReferenceStore`、`0081–0085`、`GET/POST /v1/platform-drug-references*` | 平台层 PRODUCT_INSTRUCTION 许可/独审/hash/有效性 → `clinicallyUsable`；诊所 call/overlay 有幂等+审计 | 诊所版本纳入；不全租户临床签收 |
| 平台三类目录 | `domain/platform-knowledge-source.ts`（`isReadyPlatformKnowledgeSource` / `evaluatePlatformKnowledgeSourceCatalog`）、`0086`、`GET /v1/knowledge/sources`→`platformSources` | 药典/指南/古籍**元数据** ready；类别不转剂量 | 药品说明书通路；L3/L4 候选资格；临床检索 chunk 源 |
| 诊所批次审核 | `clinic-reviewed-drug-instructions.ts`（`loadClinicReviewed*`）、`knowledge-review-entry.ts`、`routes/knowledge-releases.ts`、`KnowledgeReviewPanel` | tenant/clinic 已摄取 release 的 APPROVED+ACTIVE | 平台共享原文纳入；不读 platform 目录表 |

`reviewStatus`/`clinicallyUsable`/`ready` 保持既有限定语义；**禁止**改义为诊所 ADOPTED，禁止历史行默认 ADOPTED。

**实际缺口（源码级）**：平台目录/药品元数据**尚未**进入 `knowledge-retrieval` chunk 或 `loadClinicReviewed*`；仅有出处展示与药品 call。无诊所纳入表/API/动作。三类共享目录与药品原文**不是**同一已实现 clinical 通路。

## 2. 共用 adoption primitive（一次定义，分批挂接）

单表/单领域模型，三通路共用键与状态机；不另建微服务/库。

- **绑定键**：`tenant_id` + `clinic_id` + `catalog_kind` + `source_id` + `version_id` + `content_sha256`（缺 hash 不可 ADOPTED）。
- **`catalog_kind`**：`PLATFORM_PRODUCT_INSTRUCTION` | `PLATFORM_PHARMACOPOEIA` | `PLATFORM_OFFICIAL_GUIDANCE` | `PLATFORM_CLASSIC`（首切片可只启用一类，枚举预留）。
- **状态**：`PENDING` | `ADOPTED` | `REJECTED` | `REVOKED`。迁移后历史/新可见行默认 **PENDING**；从不由 ready/clinicallyUsable/管理员开关隐式升格。
- **决策载荷**：`applicability`、`decisionNote`（可选）、`decidedAt`、服务器解析的 `practitionerReference`（`PractitionerRole/…`）、`actorId`、`correlation_id`、`operation_id`（idempotency-key）。
- **CAS**：`expectedStatus` + 当前行版本/etag；冲突 409；不覆盖历史——撤回/改判追加事件或新行+append-only 审计。
- **同事务**：状态变更 + 审计 + 操作回执；审计失败 fail-closed。
- **Replay**：同 `operation_id` 返回原结果；须**重新核**当前平台许可/`currentlyEligible`/过期/撤回/版本 hash 与诊所成员+医师资质；平台已失效则不得维持可临床资格投影（历史决策行仍可追溯）。
- **作用域**：一诊所纳入不覆盖另一诊所；已纳入版本不自动批准新 `version_id`/新 hash。

## 3. 垂直切片与后继阶段

### 切片 A（首个可真跑闭环 — 本合同唯一允许立即实施）

目标：诊所医师对**一个**已登记平台来源版本做 ADOPT/REJECT/REVOKE，列表可见，审计可查；手工接诊不阻断。

- **挂接目录（首选）**：`PLATFORM_PHARMACOPOEIA` / `OFFICIAL_GUIDANCE` / `CLASSIC` 中已能经 `isReadyPlatformKnowledgeSource` 展示的版本（身份+hash 已在 `platform_knowledge_source_version`）。若某环境无 ready 行，合成测试行须 `isSyntheticTestOnly`，不得生产冒充。
- **闭环步骤**：L0 浏览（既有 sources）→ 医师决策 API → 持久化+审计 → 面板展示纳入状态 → 跨诊所隔离断言。
- **明确不做**：不改 `clinicallyUsable`/`ready` 判定；不接通 L3/L4 proposer；不写入 Medplum/ERP；不摄取全文进检索；不要求全平台逐份医审。

### 切片 B（后继）

同一 primitive 挂 `PLATFORM_PRODUCT_INSTRUCTION`（`platform_drug_reference` 版本/`pinnedContentSha256`），与 call/overlay 并存；纳入 ≠ call，≠ 患者当次签字。

### 切片 C（后继 / V1 临床资格）

在 0480 证据绑定之上，L3/L4 候选资格增加「本诊所 ADOPTED ∧ 平台当前仍 eligible/usable」；缺纳入/撤回/过期 → 结构化弃答；手工病历/开方继续。须新 exact 安全复核，不得把本切片 A PASS 升级为临床可用。

### 切片 D（后继）

平台**加工/改写**高风险衍生内容仍走既有 `KNOWLEDGE_RELEASE_REVIEW` 独审；与「未改官方原文的来源核验」分开。原文来源核验 ≠ 诊所临床纳入 ≠ 患者当次确认。

## 4. 允许修改路径（exact；Codex 冻结后）

仅 Integration + doctor-web 现有服务内加法；禁止新顶层服务/库/消息总线。

**新增**

- `services/integration/migrations/0087_clinic_platform_source_adoption.sql`（及对称 rollback 注释）
- `services/integration/src/domain/clinic-platform-source-adoption.ts`（+test）
- `services/integration/src/ports/clinic-platform-source-adoption-store.ts`
- `services/integration/src/database/clinic-platform-source-adoption-store.ts`（+unit/pg test）
- `services/integration/src/adapters/construction/in-memory-clinic-platform-source-adoption-store.ts`（仅测）
- `services/integration/src/routes/clinic-platform-source-adoptions.ts`（+test）

**可触改（最小接线）**

- `services/integration/src/domain/authorization-actions.ts` — 加法动作
- `services/integration/src/app.ts`、`server.ts`、`clinical-write-runtime.ts` — 装配 SQL store；缺库 503，禁静默内存生产
- `apps/doctor-web/src/api/clinic-api.ts`
- `apps/doctor-web/src/workspace/KnowledgeSourcesPanel.tsx`（+test）— 纳入区；不新建页面级设计系统
- 本文件（冻结修订）

**禁止改**：`0081–0086` 字节、`platform-knowledge-scope`/`platform-drug-reference`/`platform-knowledge-source` 既有判定语义、`clinic-reviewed-drug-instructions` 临床 loader（切片 C 前）、0480 binding、AI 锁/交接、`.agents` 证据、受保护 prior owner 文件 hash。

## 5. API / 权限 / 身份

复用：`requestContextSchema`（`x-tenant-id`/`x-clinic-id`）、`PrincipalResolver`、`AuthorizationService`、`trustedPhysicianReference` 模式（见 `routes/platform-drug-references.ts`）、`idempotency-key`→`operationId`、knowledge-review 的 audit fail-closed 模式。

**新动作**（建议名，实现时可微调但须 PHYSICIAN）：

- `PLATFORM_SOURCE_ADOPTION_READ` — DOCTOR + PHYSICIAN（可与 READ 同角色表）
- `PLATFORM_SOURCE_ADOPTION_DECIDE` — DOCTOR + `requiredQualification: PHYSICIAN`

护士/CLINIC_ADMIN/PLATFORM_ADMIN **不得**代签纳入。医师身份**仅**来自服务器 principal 资质绑定，不信任请求体 `practitionerId` 自行宣称。

**端点（Integration 既有端口；无新监听进程）**

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/clinic/platform-source-adoptions` | 本诊所纳入列表；可按 `catalogKind` 过滤 |
| POST | `/v1/clinic/platform-source-adoptions` | 决策：ADOPT/REJECT/REVOKE；body 含键字段+`expectedStatus`+`applicability`；header `Idempotency-Key`/`X-Correlation-Id` |

**请求（类型要点）**

```text
{ catalogKind, sourceId, versionId, contentSha256,
  decision: "ADOPT"|"REJECT"|"REVOKE",
  expectedStatus: "PENDING"|"ADOPTED"|"REJECTED"|"REVOKED",
  applicability: string, decisionNote?: string }
```

**响应**

```text
{ ok, replayed, adoption: { …keys, status, applicability, practitionerReference,
  decidedAt, actorId }, platformGate: { currentlyEligible|ready 投影, abstention? } }
```

公共投影不含全文、私有许可档案、患者对象。跨诊所/无资质 → 403；CAS → 409；未配置 store/缺迁移 → 503；平台版本已撤回/许可失效 → 400/结构化拒绝 ADOPT。

兼容：旧 `GET /v1/knowledge/sources` 与 `platform-drug-references` 契约不变；可选后续在 `platformSources` 条目旁挂 `clinicAdoptionStatus`（可忽略字段）。

## 6. 迁移 0087（加法）

- 表 `clinic_platform_source_adoption`：上列键 UNIQUE；`status` 默认 `PENDING`；无患者列。
- 表 `clinic_platform_source_adoption_audit`：append-only（复用 0082/0086 不可变触发器模式）。
- 操作回执表（按 `tenant_id,clinic_id,operation_id,action`）支持 replay。
- **数据影响**：空表或仅 PENDING；**零**历史自动 ADOPTED。
- 回滚：停路由/卸装配；保留审计与决策行，不删平台来源与临床史。

## 7. L0 / L3·L4 / 降级

- **L0**：既有 sources / platform-drug list 浏览不依赖 ADOPTED。
- **L3/L4**：切片 A **不激活**；切片 C 前 proposer 行为不变。激活后：无纳入/REJECTED/REVOKED/平台失效/证据冲突 → 弃答，不标可选候选。
- **手工降级**：纳入或平台目录不可用时，病历/开方/Safety/签署路径保持；UI 明示不可用，不伪造结果。
- **固定保留**：按患者 Safety、医师签署、可信诊所身份、ERP/FHIR 分属、租户隔离；包装/拆零仍归诊所现场事实，平台不编造比例。

## 8. 相称独立测试（切片 A）

- Domain：状态机/CAS/缺 hash 拒 ADOPT；ready≠ADOPTED；clinicallyUsable≠ADOPTED。
- Store/PG：同事务审计、幂等 replay、平台撤回后拒新 ADOPT、跨 tenant/clinic 隔离、重启可读。
- Route：无 PHYSICIAN、护士、错诊所、缺 idempotency、审计失败 503。
- UI：`KnowledgeSourcesPanel` 展示 PENDING/ADOPTED 与平台 ready 分列；不宣称医学全平台批准。
- **不跑**（本设计阶段）：install/type/build/全量 CI/SQL/HTTP/服务。Codex 冻结后由其在独立副本执行受影响回归；切片 C 须固定临床安全套件。

## 9. 所有权与政策边界

- 平台：出处/版本/raw hash/许可/完整性/撤回（0478/0479）。
- 诊所：版本纳入与私有补充（本合同）。
- 临床事实 → Medplum；经营/库存 → ERP；患者数据不进共享知识。
- **不**增加全平台逐份医生审批未改官方原文；**保留**高风险衍生内容合资格审查与 Safety。
- 无双源真相：纳入记录引用平台 `source_id/version_id/hash`，不复制未授权全文作第二 SoT；无来源再分发假设。

## 10. 完成定义（切片 A）

实现 + 上列测试在独立复核通过后，方可称切片 A `IMPLEMENTED`/`TESTED`（以证据为准）。在切片 C 与新 exact 安全复核完成前，**不得**声称 W12 整卡、临床候选门禁或 PRODUCTION-READY。下一动作：Codex 冻结本 scope → 再下发 Cursor 业务实施任务。
