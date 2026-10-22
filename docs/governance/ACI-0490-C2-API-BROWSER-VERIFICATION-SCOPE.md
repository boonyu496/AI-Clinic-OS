# ACI-0490 C2：浏览器 → 实际 Integration HTTP → 本地 PG 验收接线范围

状态：`DRAFT` / **设计 only**（cycle1 修订，对齐 VR049001 F01–F03）。  
设计父：`37e05e4832805c8707bac9421aac8c6d02a2108f`（其上源链含 `8d75c13febf851040df1f5a4c470cea1440b0ff6`）。  
**不授权**实现/启动/SQL/OIDC/医师·来源许可/release；不虚构 PASS。  
ACI0488 普通3+typeof-extra1、ACI0489 layout-extra1 **额度 0**；本文件只改设计契约，不改生产 route/auth/确认。

## 0. 已证 / 未证

| 链 | 状态 |
| --- | --- |
| C2 store/HTTP/`clinicalGateProof` 软件证据 | 有（独立 inject/PG，**非**本浏览器同链） |
| 0489 面板 390 + A503→B409→A UI | 有（**terminal mock fetch**，非真 HTTP/PG） |
| Browser → 真 `buildApp` 路由 → 耐久 PG → 同 app gen/apply | **NOT_VERIFIED_AS_ONE_CHAIN** |
| 真实源许可 / 医师医学签收 / V1·生产 | HUMAN_GATES / NOT_ACCEPTED |

## 1. F01 身份与 `buildApp` 装配（禁止接口错配）

### 1.1 正确 principal 适配（选定唯一做法）

`ports/principal-resolver.ts` L9：`PrincipalResolver.resolve(request): Promise<AuthenticatedPrincipal>`。  
`testing/synthetic-identity-fixtures.ts` L37 `SyntheticVerifiedIdentityResolver` 实现的是 **VerifiedIdentity** 校验口，**不得**赋给 `buildApp({ principalResolver })`。

**选定（与 `testing/live/serve-drug-import-lab.ts` L42–48 同型）：** test-only 对象直接实现 `PrincipalResolver`：

```ts
// 未来文件 serve-c2-instruction-scope-lab.ts 内联；角色随进程切换
const principalResolver: PrincipalResolver = {
  resolve: async () => ({
    id: "synthetic-c2-lab-doctor",
    roleAssignments: [{ role: "DOCTOR", tenantId: "ten-c2-lab", clinicId: "cli-c2-lab", active: true }],
    clinicMemberships: [{ tenantId: "ten-c2-lab", clinicId: "cli-c2-lab", active: true }],
    clinicalQualifications: [{
      type: "PHYSICIAN",
      tenantId: "ten-c2-lab",
      clinicId: "cli-c2-lab",
      active: true,
      practitionerReference: "PractitionerRole/synthetic-c2-lab-physician",
    }],
  }),
};
```

形态对齐 `routes/clinic-platform-source-adoptions.test.ts` `doctor()` L82–101（那里用 `vi.fn`；lab 用稳定 async 函数）。  
负例进程：**整进程**换 `resolve` 返回值（`nurse` L104–119 / `clinicAdmin` L122–130 / 跨 `clinicId`），不靠请求头伪造。  
标签：`SYNTHETIC_SERVER_PRINCIPAL` — **不是** OIDC/IAM 证明。本最小路径 **不跑** 真实 OIDC；未跑则禁止写 `LOOPBACK_OIDC` PASS。

### 1.2 Path A `buildApp` 必填选项（完整、无“继承省略”）

单进程 `buildApp({...})` 必须显式传入下列键（`app.ts` 转发点注明）。缺任一则对应路由 503/空，**停场景**，不改生产去放宽。

| `buildApp` 选项 | 构造 / 来源 | 为何需要 |
| --- | --- | --- |
| `principalResolver` | 上节固定 `AuthenticatedPrincipal` | `registerClinicPlatformSourceAdoptionRoutes` L823–825；knowledge L784–786 / L797–799；medication L897–899 |
| `clinicPlatformSourceAdoptionStore` | `new PostgresClinicPlatformSourceAdoptionStore(database)`（`clinic-platform-source-adoption-store.ts` L606–615；内含 `instructionOriginMappings` + `clinicalScopes`） | adoption/mapping/scope/product-versions L816–821；medication gate L891–895 |
| `knowledgeReferenceCatalogRepository` | `new PostgresKnowledgeReferenceCatalogRepository(database)`（`knowledge-reference-catalog-repository.ts` L475–476） | `registerKnowledgeReleaseRoutes` L777–782；`registerKnowledgeDrugInstructionRoutes` L790–795；medication 知识检索 L904–908 |
| `now` | `() => new Date("2026-10-22T12:00:00.000Z")` 或真实时钟（lab 配置字段固定） | 决策时间可复现 |
| `authorizationService` | **省略** → `buildApp` 默认 `new DefaultAuthorizationService()`（`app.ts` L310–311） | 保持生产默认门闸，不换宽松实现 |

**浏览器 mapping/scope/产品版本/知识列表阶段不需要**（本阶段不装配；缺少时相关路由保持未配置失败闭合）：`clinicalGateway`、`clinicalRecordGateway`、`platformClinicRegistry`、`clinicMedicalProfileRepository`、`clinicProfileReadPort`、`platformDrugReferenceStore`、`medicationCandidate*`、`safetyRulePackProvider`、`prescriptionDraftRepository`、`drugCatalogReader`。

**同 app 后续 gen/apply 探针阶段另需显式装配（仍同一 `buildApp` 实例 / 同一 PG）：**

| 选项 | test-only 实现（未来文件内） | 用途 |
| --- | --- | --- |
| `clinicalGateway` | `testing/live/c2-lab-synthetic-clinical-gateway.ts`：固定返回合成 Encounter/Patient（无真实 FHIR 写） | `medication-candidates.ts` L322–326 |
| `clinicalRecordGateway` | 同目录 synthetic：固定 Condition 列表含与 scope ICD 对齐的已确认诊断 | L327–331 |
| `safetyRulePackProvider` | 复用现有测试用 **固定** Safety pack 工厂（与 `medication-candidates.test.ts` 同族）；**禁止**空 pack / 跳过规则 | L415–424；L901–903 |
| `medicationCandidateProposer` | 固定返回一条 WESTERN 候选（合成药码，绑定种子说明书证据字段） | L919–922 |
| `medicationCandidateRunRepository` | 进程内 Map 仓储 | L924–928 |
| `medicationCandidateAuditRepository` | 进程内 Map 仓储（写入失败可另测 fail-closed，本链默认成功） | L930–934 |
| `medicationCandidateApplyReceiptRepository` | 进程内 Map 仓储 | L936–940 |
| `medicationCandidateApplyWriter` | **Spy writer**：记录 `commitApply` 调用次数/参数，**永不**写 Medplum/处方草稿 | L942–946；F03 零写证明 |
| `prescriptionDraftRepository` | 若 apply 路径 requireConfigured，给拒绝型 stub（任何 `save` throw/`ok:false`） | L948–949 |
| `drugCatalogReader` | 只读合成目录含候选药码 | L951–952 |
| `knowledgeRetrievalChunkRepository` / `knowledgeEmbeddingProvider` | **不传**（可选）；检索可走 catalog 退化路径，须在探针日志标明 | L910–917 |

`platformClinicRegistry`：**本链不传**。若未来某路由硬依赖再单列阻塞，不假装已接。

授权动作保持 `authorization-actions.ts` L400–408：`PLATFORM_SOURCE_ADOPTION_READ/DECIDE` = DOCTOR + PHYSICIAN。

## 2. F02 唯一 test-only 路径与可执行契约

### 2.1 未来新增文件白名单（精确 8 路径，无 or）

1. `services/integration/src/testing/live/c2-instruction-scope-lab.config.example.json`  
2. `services/integration/src/testing/live/c2-instruction-scope-lab.seed.mts`  
3. `services/integration/src/testing/live/serve-c2-instruction-scope-lab.mts`  
4. `services/integration/src/testing/live/c2-lab-response-drop-proxy.mts`  
5. `services/integration/src/testing/live/c2-instruction-scope-lab.probe.mts`  
6. `apps/doctor-web/e2e/fixtures/vite.c2-instruction-scope-lab.config.ts`  
7. `apps/doctor-web/e2e/fixtures/clinic-instruction-scope-live.html`  
8. `apps/doctor-web/e2e/fixtures/clinic-instruction-scope-live.tsx`  

另允许新建（非业务）：`docs/governance/ACI-0490-C2-API-BROWSER-VERIFICATION-RUNBOOK.md`（实现后由执行者写操作回执，**本设计轮不创建**）。

**禁止改：** 生产 `InstructionOriginMappingPanel.tsx` 逻辑、`routes/*`、`server.ts`、鉴权、`0089/0090` 正文、0489 mock harness、行政文件。

### 2.2 非密钥配置 schema（`c2-instruction-scope-lab.config.example.json`）

```json
{
  "runId": "aci0490-c2lab-YYYYMMDD-HHMMSS-xxxxxxxx",
  "databaseUrl": "postgresql://USER@127.0.0.1:5432/aci0490_c2_lab",
  "schemaName": "c2lab_RUNID_SUFFIX",
  "tenantId": "ten-c2-lab",
  "clinicId": "cli-c2-lab",
  "foreignTenantId": "ten-c2-other",
  "foreignClinicId": "cli-c2-other",
  "integrationBindHost": "127.0.0.1",
  "integrationPort": 3411,
  "proxyPort": 3410,
  "viteHost": "127.0.0.1",
  "vitePort": 5190,
  "releaseId": "11111111-1111-4111-8111-111111111111",
  "instructionIdA": "22222222-2222-4222-8222-222222222222",
  "instructionIdB": "33333333-3333-4333-8333-333333333333",
  "platformSourceId": "ref-product-1",
  "platformVersionId": "ver-product-1",
  "contentSha256": "<64-hex of synthetic body>",
  "structuredContentSha256": "<64-hex clinicalScopeInstructionStructuredContentSha256>",
  "reviewedBy": "PractitionerRole/synthetic-c2-lab-physician",
  "reviewedAt": "2026-10-01T02:00:00.000Z",
  "indicationIcd10Codes": ["J18.9", "J15.9"],
  "labClockIso": "2026-10-22T12:00:00.000Z",
  "evidenceDir": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab/<runId>"
}
```

约束：`databaseUrl` host ∈ {`127.0.0.1`,`localhost`}；pathname 库名必须为 `aci0490_c2_lab`；`schemaName` 每 run 唯一；**禁止**继承进程全局 `.env` 作为密钥源——启动只用 `C2_LAB_CONFIG` 指向该 JSON 的绝对路径。无 token/password 字段（本机 trust/peer 或 OS 用户）。

### 2.3 迁移逐文件（`search_path=<schemaName>`，顺序固定）

1. `0037_knowledge_source_catalog.sql`  
2. `0048_knowledge_reference_catalog.sql`  
3. `0058_knowledge_official_public_notice_license.sql`  
4. `0059_knowledge_reference_drug_instruction.sql`  
5. `0078_knowledge_release_provenance.sql`  
6. `0081_platform_drug_reference.sql`  
7. `0082_platform_drug_reference_audit.sql`  
8. `0083_platform_drug_instruction_versions.sql`  
9. `0084_platform_drug_instruction_eligibility.sql`  
10. `0085_platform_drug_instruction_license_scope.sql`  
11. `0087_clinic_platform_source_adoption.sql`  
12. `0088_clinic_platform_product_instruction_adoption.sql`  
13. `0089_clinic_instruction_origin_mapping.sql`  
14. `0090_clinic_product_instruction_clinical_scope.sql`  

种子逻辑（`c2-instruction-scope-lab.seed.mts`）：按 `clinic-product-instruction-clinical-scope-store.pg.test.ts` 的 INSERT 形状写入 **合成** `knowledge_ingestion_release`、`knowledge_reference_drug_instruction`（A/B）、`platform_drug_instruction_version`、eligibility/license、以及 `clinic_platform_source_adoption` 使 `PLATFORM_PRODUCT_INSTRUCTION` 对本诊所有效；所有 title/URI 含 `假设` / `example.invalid`。输出 stdout 一行 JSON：`{"seeded":true,"releaseId":"...","instructionIdA":"...","instructionIdB":"..."}`。

### 2.4 有序命令（精确 cwd；实现后执行，本轮 NOT_RUN）

```bash
# 0) preflight：源 tree、E>=20、RAM>=2、C>=3、D>=10；3410/3411/5190 空闲；配置 JSON 校验
set C2_LAB_CONFIG=D:/Temp/ai-clinic-os-tests/aci0490-c2lab/<runId>/c2-instruction-scope-lab.config.json

# 1) seed（仓库根）
cd services/integration
node --import tsx src/testing/live/c2-instruction-scope-lab.seed.mts

# 2) Fastify lab 真路由（3411）
node --import tsx src/testing/live/serve-c2-instruction-scope-lab.mts
# stdout: C2_LAB_LISTEN 127.0.0.1:3411 pid=<n>

# 3) 响应丢弃代理（3410→3411）；浏览器只打 3410
node --import tsx src/testing/live/c2-lab-response-drop-proxy.mts
# stdout: C2_LAB_PROXY 127.0.0.1:3410 -> 3411 pid=<n>

# 4) Vite UI（doctor-web）
cd apps/doctor-web
corepack pnpm exec vite --config e2e/fixtures/vite.c2-instruction-scope-lab.config.ts --host 127.0.0.1 --port 5190 --strictPort
# URL: http://127.0.0.1:5190/e2e/fixtures/clinic-instruction-scope-live.html

# 5) 浏览器：playwright-cli 按 ACI-0489 runbook 操作生产面板（无 terminal mock）
# 6) 同链探针
cd services/integration
node --import tsx src/testing/live/c2-instruction-scope-lab.probe.mts

# 7) 停止：仅 kill 本 run 记录的 vite/lab/proxy PID；保留 evidenceDir；不重试
```

`vite.c2-instruction-scope-lab.config.ts` 契约：`server.proxy["/api"].target = "http://127.0.0.1:3410"`，`rewrite` 去掉 `/api` 前缀；`reuseExistingServer` 不适用（CLI 新进程）。

`clinic-instruction-scope-live.tsx` 契约：`import { InstructionOriginMappingPanel } from "../../src/workspace/InstructionOriginMappingPanel"`；挂载前 **不**替换 `window.fetch`；`VITE_CLINIC_TENANT_ID=ten-c2-lab`、`VITE_CLINIC_ID=cli-c2-lab` 仅由该 Vite config `define`/`env` 注入。

### 2.5 只读核验 SQL（参数：`$1=tenant` `$2=clinic` `$3=release` `$4=instruction`）

**Mapping 当前行**

```sql
SELECT status, revision, catalog_kind, source_id, version_id, content_sha256,
       practitioner_reference, actor_id, correlation_id
  FROM clinic_instruction_origin_mapping
 WHERE tenant_id=$1 AND clinic_id=$2
   AND knowledge_release_id=$3::uuid AND instruction_id=$4::uuid;
```

期望 CONFIRM 后：`status='BOUND'`，`revision>=1`，`catalog_kind='PLATFORM_PRODUCT_INSTRUCTION'`。

**Mapping 收据计数**

```sql
SELECT count(*)::int AS n
  FROM clinic_instruction_origin_mapping_operation_receipt
 WHERE tenant_id=$1 AND clinic_id=$2 AND operation_id=$5 AND action='DECIDE';
```

期望：同 `Idempotency-Key`（即 route `operationId`）成功决策后 `n=1`；重放不增行。

**Mapping 审计**

```sql
SELECT action, decision, to_status, to_revision, result, correlation_id
  FROM clinic_instruction_origin_mapping_audit
 WHERE tenant_id=$1 AND clinic_id=$2
   AND knowledge_release_id=$3::uuid AND instruction_id=$4::uuid
 ORDER BY created_at ASC;
```

**Scope 当前行 / 收据 / 审计** — 表名换为  
`clinic_product_instruction_clinical_scope`、  
`clinic_product_instruction_clinical_scope_operation_receipt`、  
`clinic_product_instruction_clinical_scope_audit`；  
CONFIRM 后期望 `status='CONFIRMED'`，`mapping_revision` 与映射 revision 一致，`indication_icd10_codes` JSON 含所选 ICD。

### 2.6 Typed HTTP 信封期望（真路由）

浏览器/探针请求头（无 bearer）：`Accept: application/json`，`x-tenant-id: ten-c2-lab`，`x-clinic-id: cli-c2-lab`，`x-correlation-id: <uuid>`；POST 另加 `Idempotency-Key`、`Content-Type: application/json`。

| 调用 | 成功体（节选） |
| --- | --- |
| GET `.../instruction-origin-mappings?knowledgeReleaseId&instructionId` | `data.mapping`，`data.clinicalSuggestionsEnabled===false`，`data.isPatientRecord===false` |
| POST `.../instruction-origin-mappings` CONFIRM/REVOKE | `data.ok===true`，`data.decisionReceipt.operationId`，`data.currentMapping`，suggestions false |
| GET/POST `.../instruction-clinical-scopes` | `data.scope`，`data.authoritySnapshot`（GET），POST 含 `data.currentScope`；suggestions false |
| GET `.../product-instruction-versions` | `data.versions[]` |
| GET `/v1/knowledge/releases`、`/v1/knowledge/releases/:id/drug-instructions` | 面板可选中合成 A/B |

失败：医师门闸拒绝 → 非 2xx + 稳定 `error.code`（与现 route 一致）；未知路由不发外网。

## 3. F03 同 app / 同 PG：浏览器决策 → gen/proof → 失效 → stale apply

整链共用 **一个** `serve-c2-instruction-scope-lab.mts` 进程、**一个** PG schema、**同一** `PostgresClinicPlatformSourceAdoptionStore` 实例。禁止用另一个 in-memory `medication-candidates.test.ts` 冒充本链。

### 3.1 阶段 A — 浏览器 → 代理:3410 → lab:3411 → PG

1. 打开 live HTML；选 release → instruction A → platform version；CONFIRM mapping；勾 ICD；CONFIRM scope；可选 REVOKE 再 CONFIRM（桌面/390 各一趟）。  
2. 每个成功 POST：保存浏览器侧 `Idempotency-Key`+body；用 §2.5 SQL 断言行/审计/收据。  
3. **提交后丢响应（原键恢复）**：配置 proxy 规则 `dropResponseOnce` = `{ method:POST, pathIncludes:"instruction-origin-mappings", instructionId:A }`：上游 lab 已 200 且 PG 已有 receipt 后，对浏览器返回 **503** + JSON `error.code="INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN"`（proxy 合成客户端可见未知，**不**改生产 route）。UI 保留 pending；同键重试 → lab 收据重放 `replayed:true` 或等价成功；SQL `operation_receipt` 仍 `n=1`。  
4. **A503→B409→A**：在 A 仍 pending 时切 B CONFIRM：proxy 或真实 CAS 返回 **409** `INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT`（B 不写成功 / 或写失败均可，但 **A 收据不变**）；回 A 同 key/body 再 POST。Scope 路径对称（`CLINICAL_SCOPE_*` 码）。  
5. **跨 tenant/clinic**：probe 用错误 `x-tenant-id`/`x-clinic-id` 打同一 operation；期望拒绝；SQL 目标行 revision/status **不变**。  
6. **NURSE / CLINIC_ADMIN**：停医师 lab，启同配置负例 principal 进程（端口同契约或 `integrationPort+10` 写入 config `negativeIntegrationPort`）；POST DECIDE → 拒绝；医师 schema 行无副作用。

### 3.2 阶段 B — 同 lab HTTP gen / proof / stale apply（`c2-instruction-scope-lab.probe.mts`）

固定 `encounterId=enc-c2-lab-1`，`candidateId` 取 generate 响应。

| 步 | 请求 | 期望 |
| --- | --- | --- |
| B1 | `POST /v1/encounters/enc-c2-lab-1/medication-candidates`（body 按现 route schema；头同 §2.6） | 200；至少一个候选含 **`clinicalGateProof`**（由 `applyClinicalGateProofToCandidate`，`medication-candidates.ts` ~L675）；run/audit 仓储各 ≥1 条 |
| B2 | 持久化证明：读 run 仓储中该次 generation 记录的 proof/hash 字段与响应一致 | 相等 |
| B3 | `POST .../instruction-origin-mappings` REVOKE（或 CONFIRM 新 platform tuple 造成 mapping revision++）再按需 scope REVOKE/CONFIRM | PG mapping/scope 新 revision；旧 proof 所钉 revision/sha **失效** |
| B4 | `POST /v1/encounters/enc-c2-lab-1/medication-candidates/{candidateId}/apply`，body 带 generate 时的 `clinicalGateProof` / version | **非 2xx**；业务码表示闸门/证明失效（与现 route L882+ / pinnedProof 校验一致） |
| B5 | 读 `medicationCandidateApplyWriter` spy：`commitApplyCalls===0` | 无临床写 |
| B6 | （可选）再次 generate 得新 proof 后 apply 仍可被 Safety/其他门拒绝，但 **不得** 在 B4 失败时已写草稿 | spy 仍 0 |

### 3.3 本链全部 synthetic 依赖清单（固定 Safety，不放宽）

| 依赖 | 性质 |
| --- | --- |
| `PrincipalResolver` 固定医师/护士/管理员 | 合成 |
| PG 种子 release/instruction/platform/adoption | 合成文本与 `example.invalid` |
| `clinicalGateway` / `clinicalRecordGateway` | 合成 Encounter/Patient/Condition；**零** FHIR 网络写 |
| `medicationCandidateProposer` | 合成候选 |
| run/audit/applyReceipt 仓储 | 进程内 |
| `medicationCandidateApplyWriter` | spy，零写 |
| `safetyRulePackProvider` | **固定**规则包；缺包 → 现网 `SAFETY_ENGINE_UNAVAILABLE` 空结果，**不得**为通而卸 Safety |
| `drugCatalogReader` / 拒绝型 `prescriptionDraftRepository` | 合成 |
| 响应丢弃 proxy | test-only 传输故障 |
| embedding/chunk/ERP/Medplum/OIDC/真实患者 | **不调用** |

旧 `medication-candidates.test.ts` in-memory 仅允许 **hash 适用性引用** 为软件行为说明，**不计入**本 connected 证据。

## 4. 证据 / 关闭 / 宣称

- Manifest rawhash：config、迁移文件名列表、seed stdout、浏览器截图/trace（无 Authorization）、Idempotency-Key、POST body、§2.5 SQL 结果、proxy/lab/vite PID 启停回执、probe spy 计数。  
- 失败/超时：只停本 run PID；保留 evidence；**不重试**。  
- 最多宣称：`CONNECTED_TRANSPORT_SYNTHETIC_PRINCIPAL_LOCAL_PG`。  
- **不是** full clinical E2E、真实 OIDC、源许可、医师签收、C2 临床激活、W12/W13/V1、生产验收。

## 5. 阻塞（只报告）

若 `PostgresKnowledgeReferenceCatalogRepository` 所列 SQL 与种子列不齐导致 GET releases 空：记 `knowledge-reference-catalog-repository.ts` + 缺列，停浏览器场景。  
若 product versions 依赖平台表未种子：停 mapping CONFIRM。  
不得通过改生产确认/鉴权“修通”。
