# ACI-0490 C2：浏览器 → 实际 Integration HTTP → 本地 PG 验收接线范围

状态：`DRAFT` / **设计 only**（cycle2，对齐 VR049002 F02–F04；F01 身份接口已关闭）。  
设计父：`6fa0b4d9abfed4e85b01fcc1450565ce0489a698`。  
**不授权**实现/启动/SQL/OIDC/医师·来源许可/release；不虚构 PASS。  
ACI0488/0489 业务修复额度 **0**；本轮只改本 md。

## 0. 已证 / 未证

| 链 | 状态 |
| --- | --- |
| C2 store/HTTP/`clinicalGateProof` 软件证据 | 有（非本浏览器同链） |
| 0489 面板 UI + mock fetch | 有（非真 HTTP/PG） |
| Browser → 真 `buildApp` → 耐久 PG → 同 app gen/apply | **NOT_VERIFIED_AS_ONE_CHAIN** |
| 真实源许可 / 医师签收 / V1·生产 | HUMAN_GATES / NOT_ACCEPTED |

## 1. F01（已关闭，保留）

`buildApp({ principalResolver })` 必须实现 `ports/principal-resolver.ts` L9：`resolve(request) → AuthenticatedPrincipal`。  
形态对齐 `serve-drug-import-lab.ts` L42–48 与 `clinic-platform-source-adoptions.test.ts` `doctor()` L82–101。  
**禁止**把 `SyntheticVerifiedIdentityResolver` 当作 `principalResolver`。  
标签：`SYNTHETIC_SERVER_PRINCIPAL`（非 OIDC）。

## 2. 唯一 test-only 白名单（9 路径；无 or；adapter 内联）

1. `services/integration/src/testing/live/c2-instruction-scope-lab.config.example.json`  
2. `services/integration/src/testing/live/c2-instruction-scope-lab.secrets.example.json`（仅本机私有副本路径约定；**永不**写入 evidence）  
3. `services/integration/src/testing/live/c2-instruction-scope-lab.seed.mts`  
4. `services/integration/src/testing/live/serve-c2-instruction-scope-lab.mts`（**内联** synthetic `clinicalGateway` / `clinicalRecordGateway` / proposer / Safety pack 引用 / Map 仓储 / apply writer spy；不另建 gateway 文件）  
5. `services/integration/src/testing/live/c2-lab-response-drop-proxy.mts`  
6. `services/integration/src/testing/live/c2-instruction-scope-lab.probe.mts`（含只读 snapshot API）  
7. `apps/doctor-web/e2e/fixtures/vite.c2-instruction-scope-lab.config.ts`  
8. `apps/doctor-web/e2e/fixtures/clinic-instruction-scope-live.html`  
9. `apps/doctor-web/e2e/fixtures/clinic-instruction-scope-live.tsx`  

禁止改生产 panel/route/auth/迁移/旧测试/行政。N01：`clinicMedicalProfileRepository` 未配置时 `rxModeAllowsCandidateKind` 兼容为 true —— **不视为缺陷、不改策略**。

## 3. F02 配置 / PG 凭据 / SQL / PowerShell

### 3.1 非密钥配置（`c2-instruction-scope-lab.config.example.json`）

```json
{
  "runId": "aci0490-c2lab-YYYYMMDD-HHMMSS-xxxxxxxx",
  "repoRoot": "E:/Clinic-Work/candidates/<exact-checkout>",
  "configPath": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab/<runId>/c2-instruction-scope-lab.config.json",
  "secretsPath": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab/<runId>/c2-instruction-scope-lab.secrets.json",
  "evidenceDir": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab/<runId>/evidence",
  "databaseHost": "127.0.0.1",
  "databasePort": 5432,
  "databaseName": "aci0490_c2_lab",
  "schemaName": "c2lab_<runIdSuffix>",
  "tenantId": "ten-c2-lab",
  "clinicId": "cli-c2-lab",
  "foreignTenantId": "ten-c2-other",
  "foreignClinicId": "cli-c2-other",
  "doctorIntegrationPort": 3411,
  "proxyPort": 3410,
  "nurseIntegrationPort": 3420,
  "adminIntegrationPort": 3421,
  "foreignClinicDoctorPort": 3422,
  "vitePort": 5190,
  "viteHost": "127.0.0.1",
  "releaseId": "11111111-1111-4111-8111-111111111111",
  "instructionIdA": "22222222-2222-4222-8222-222222222222",
  "instructionIdB": "33333333-3333-4333-8333-333333333333",
  "platformSourceId": "ref-product-1",
  "platformVersionId": "ver-product-1",
  "contentSha256": "<64-hex>",
  "structuredContentSha256": "<64-hex>",
  "reviewedBy": "PractitionerRole/synthetic-c2-lab-physician",
  "reviewedAt": "2026-10-01T02:00:00.000Z",
  "indicationIcd10Codes": ["J18.9", "J15.9"],
  "labClockIso": "2026-10-22T12:00:00.000Z",
  "fault": {
    "mappingA": {
      "mode": "dropDownstreamResponseOnceAfterUpstreamCommit",
      "method": "POST",
      "pathIncludes": "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
      "instructionId": "22222222-2222-4222-8222-222222222222",
      "clientStatus": 503,
      "clientErrorCode": "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN"
    },
    "mappingB": {
      "mode": "injectConflictWithoutForward",
      "method": "POST",
      "pathIncludes": "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
      "instructionId": "33333333-3333-4333-8333-333333333333",
      "clientStatus": 409,
      "clientErrorCode": "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT"
    },
    "scopeA": {
      "mode": "dropDownstreamResponseOnceAfterUpstreamCommit",
      "method": "POST",
      "pathIncludes": "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
      "instructionId": "22222222-2222-4222-8222-222222222222",
      "clientStatus": 503,
      "clientErrorCode": "CLINICAL_SCOPE_OUTCOME_UNKNOWN"
    },
    "scopeB": {
      "mode": "injectConflictWithoutForward",
      "method": "POST",
      "pathIncludes": "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
      "instructionId": "33333333-3333-4333-8333-333333333333",
      "clientStatus": 409,
      "clientErrorCode": "CLINICAL_SCOPE_CAS_CONFLICT"
    }
  },
  "role": "DOCTOR_PHYSICIAN"
}
```

`c2-instruction-scope-lab.secrets.example.json`（仅私有工作副本）：

```json
{
  "databaseUser": "<local-role>",
  "databasePassword": "<private>",
  "databaseUrl": "postgresql://<local-role>:<private>@127.0.0.1:5432/aci0490_c2_lab"
}
```

凭据契约：每 run **新建**库 `aci0490_c2_lab`（或专用实例）+ 唯一 `schemaName`；`secretsPath` ACL 仅执行者可读；启动用子进程环境变量 `C2_LAB_CONFIG` / `C2_LAB_SECRETS` 指向绝对路径；**禁止**继承交互 shell 里无关密钥、**禁止**假设 peer/trust 无密码、**禁止**改本机 `pg_hba`/全局角色；evidence 只记 `databaseHost/Port/Name/schemaName` 红acted，**不**记 password/完整 URL。

### 3.2 `buildApp` 装配（医生主进程 `serve-c2-instruction-scope-lab.mts`）

显式传入：`principalResolver`（医师）、`clinicPlatformSourceAdoptionStore=new PostgresClinicPlatformSourceAdoptionStore(database)`、`knowledgeReferenceCatalogRepository=new PostgresKnowledgeReferenceCatalogRepository(database)`、`now`、以及 gen 阶段内联：`clinicalGateway`、`clinicalRecordGateway`、`safetyRulePackProvider`（固定包）、`medicationCandidateProposer`、`medicationCandidateRunRepository`（Map）、`medicationCandidateAuditRepository`（Map）、`medicationCandidateApplyReceiptRepository`（Map）、`medicationCandidateApplyWriter`（spy）、拒绝型 `prescriptionDraftRepository`、`drugCatalogReader`。  
`authorizationService` 用 `buildApp` 默认。不传 `clinicMedicalProfileRepository`（N01 兼容，不改）。

负角色进程：同 seed/同 schema，**新** `serve-...` 实例，`role`∈{`NURSE`,`CLINIC_ADMIN`,`FOREIGN_CLINIC_DOCTOR`}，端口分别为 `nurseIntegrationPort` / `adminIntegrationPort` / `foreignClinicDoctorPort`；**不得**重启医生 3411、不得复用失败 run、不得用 caller header 改身份。

### 3.3 迁移逐文件

`0037_knowledge_source_catalog.sql` → `0048_knowledge_reference_catalog.sql` → `0058_knowledge_official_public_notice_license.sql` → `0059_knowledge_reference_drug_instruction.sql` → `0078_knowledge_release_provenance.sql` → `0081_platform_drug_reference.sql` → `0082_platform_drug_reference_audit.sql` → `0083_platform_drug_instruction_versions.sql` → `0084_platform_drug_instruction_eligibility.sql` → `0085_platform_drug_instruction_license_scope.sql` → `0087_clinic_platform_source_adoption.sql` → `0088_clinic_platform_product_instruction_adoption.sql` → `0089_clinic_instruction_origin_mapping.sql` → `0090_clinic_product_instruction_clinical_scope.sql`。

### 3.4 只读 SQL（0090/0089 实字段；receipt action 源码字面量）

Mapping store：`DECIDE_ACTION = "DECIDE_ORIGIN_MAPPING"`（`clinic-instruction-origin-mapping-store.ts` L37）。  
Scope store：`DECIDE_ACTION = "DECIDE_CLINICAL_SCOPE"`（`clinic-product-instruction-clinical-scope-store.ts` L48）。

**Mapping 当前行**

```sql
SELECT status, revision, catalog_kind, source_id, version_id, content_sha256,
       practitioner_reference, actor_id, decided_at, correlation_id, updated_at
  FROM clinic_instruction_origin_mapping
 WHERE tenant_id = $1 AND clinic_id = $2
   AND knowledge_release_id = $3::uuid AND instruction_id = $4::uuid;
```

**Mapping 收据（按 operation_id=Idempotency-Key）**

```sql
SELECT id, operation_id, action, actor_id, payload_hash, result_json, created_at
  FROM clinic_instruction_origin_mapping_operation_receipt
 WHERE tenant_id = $1 AND clinic_id = $2
   AND operation_id = $5 AND action = 'DECIDE_ORIGIN_MAPPING';
```

期望成功决策后恰好 1 行；同键重放不增行。

**Mapping 审计**

```sql
SELECT id, action, from_status, to_status, from_revision, to_revision, decision,
       catalog_kind, source_id, version_id, content_sha256, practitioner_reference,
       actor_id, operation_id, payload_hash, correlation_id, result, created_at
  FROM clinic_instruction_origin_mapping_audit
 WHERE tenant_id = $1 AND clinic_id = $2
   AND knowledge_release_id = $3::uuid AND instruction_id = $4::uuid
 ORDER BY created_at ASC;
```

**Scope 当前行**

```sql
SELECT status, revision, catalog_kind, source_id, version_id, content_sha256,
       mapping_revision, instruction_structured_content_sha256,
       reviewed_by, reviewed_at, indication_icd10_codes, scope_payload_sha256,
       practitioner_reference, actor_id, decided_at, correlation_id, updated_at
  FROM clinic_product_instruction_clinical_scope
 WHERE tenant_id = $1 AND clinic_id = $2
   AND knowledge_release_id = $3::uuid AND instruction_id = $4::uuid;
```

**Scope 收据**

```sql
SELECT id, operation_id, action, actor_id, payload_hash, result_json, created_at
  FROM clinic_product_instruction_clinical_scope_operation_receipt
 WHERE tenant_id = $1 AND clinic_id = $2
   AND operation_id = $5 AND action = 'DECIDE_CLINICAL_SCOPE';
```

**Scope 审计**

```sql
SELECT id, action, from_status, to_status, from_revision, to_revision, decision,
       catalog_kind, source_id, version_id, content_sha256, mapping_revision,
       instruction_structured_content_sha256, reviewed_by, reviewed_at,
       indication_icd10_codes, scope_payload_sha256, practitioner_reference,
       actor_id, operation_id, payload_hash, correlation_id, result, created_at
  FROM clinic_product_instruction_clinical_scope_audit
 WHERE tenant_id = $1 AND clinic_id = $2
   AND knowledge_release_id = $3::uuid AND instruction_id = $4::uuid
 ORDER BY created_at ASC;
```

**B 零成功写探针（mapping）** — fault B 之后：

```sql
SELECT count(*)::int AS mapping_rows FROM clinic_instruction_origin_mapping
 WHERE tenant_id=$1 AND clinic_id=$2 AND instruction_id=$4::uuid;
SELECT count(*)::int AS receipts FROM clinic_instruction_origin_mapping_operation_receipt
 WHERE tenant_id=$1 AND clinic_id=$2 AND action='DECIDE_ORIGIN_MAPPING'
   AND result_json::text LIKE '%' || $4::text || '%';
```

期望相对 fault 前基线：**增量均为 0**（`injectConflictWithoutForward` 不转发上游）。

### 3.5 Windows PowerShell 契约（唯一命令面）

```powershell
# 变量均为绝对路径；每个命令独立 Set-Location；env 仅注入子进程
$RepoRoot   = "E:\Clinic-Work\candidates\<exact-checkout>"
$RunId      = "aci0490-c2lab-<stamp>-<rand>"
$RunDir     = "D:\Temp\ai-clinic-os-tests\aci0490-c2lab\$RunId"
$Config     = "$RunDir\c2-instruction-scope-lab.config.json"
$Secrets    = "$RunDir\c2-instruction-scope-lab.secrets.json"
$Evidence   = "$RunDir\evidence"
$PidFile    = "$RunDir\owned-pids.json"
New-Item -ItemType Directory -Force -Path $Evidence | Out-Null
# preflight: E/RAM/C/D；3410/3411/3420/3421/3422/5190 空闲；secrets 存在且非 evidence 子树

# 1 seed
Set-Location "$RepoRoot\services\integration"
$p = Start-Process -FilePath "node" -ArgumentList "--import","tsx","src/testing/live/c2-instruction-scope-lab.seed.mts" `
  -WorkingDirectory "$RepoRoot\services\integration" `
  -Environment @{ C2_LAB_CONFIG = $Config; C2_LAB_SECRETS = $Secrets } `
  -PassThru -NoNewWindow -Wait
if ($p.ExitCode -ne 0) { throw "seed failed" }

# 2 doctor lab 3411（保持存活至探针结束；不因负角色重启）
$lab = Start-Process -FilePath "node" -ArgumentList "--import","tsx","src/testing/live/serve-c2-instruction-scope-lab.mts" `
  -WorkingDirectory "$RepoRoot\services\integration" `
  -Environment @{ C2_LAB_CONFIG = $Config; C2_LAB_SECRETS = $Secrets; C2_LAB_ROLE = "DOCTOR_PHYSICIAN" } `
  -PassThru -NoNewWindow
# 将 $lab.Id 追加 $PidFile

# 3 proxy 3410→3411
$proxy = Start-Process -FilePath "node" -ArgumentList "--import","tsx","src/testing/live/c2-lab-response-drop-proxy.mts" `
  -WorkingDirectory "$RepoRoot\services\integration" `
  -Environment @{ C2_LAB_CONFIG = $Config } `
  -PassThru -NoNewWindow

# 4 vite 5190
Set-Location "$RepoRoot\apps\doctor-web"
$vite = Start-Process -FilePath "corepack" -ArgumentList "pnpm","exec","vite","--config","e2e/fixtures/vite.c2-instruction-scope-lab.config.ts","--host","127.0.0.1","--port","5190","--strictPort" `
  -WorkingDirectory "$RepoRoot\apps\doctor-web" `
  -Environment @{ C2_LAB_CONFIG = $Config; VITE_CLINIC_TENANT_ID = "ten-c2-lab"; VITE_CLINIC_ID = "cli-c2-lab" } `
  -PassThru -NoNewWindow

# 5 playwright-cli 打开 http://127.0.0.1:5190/e2e/fixtures/clinic-instruction-scope-live.html （操作见 §4）
# 6 probe（同医生 app：HTTP→3411 或 probe 附接；见 §5）
Set-Location "$RepoRoot\services\integration"
$probe = Start-Process -FilePath "node" -ArgumentList "--import","tsx","src/testing/live/c2-instruction-scope-lab.probe.mts" `
  -WorkingDirectory "$RepoRoot\services\integration" `
  -Environment @{ C2_LAB_CONFIG = $Config; C2_LAB_SECRETS = $Secrets } `
  -PassThru -NoNewWindow -Wait

# 7 负角色（新进程/固定端口；医生不杀）
foreach ($role in @(@{r="NURSE";p=3420},@{r="CLINIC_ADMIN";p=3421},@{r="FOREIGN_CLINIC_DOCTOR";p=3422})) {
  Start-Process -FilePath "node" -ArgumentList "--import","tsx","src/testing/live/serve-c2-instruction-scope-lab.mts" `
    -WorkingDirectory "$RepoRoot\services\integration" `
    -Environment @{ C2_LAB_CONFIG = $Config; C2_LAB_SECRETS = $Secrets; C2_LAB_ROLE = $role.r; C2_LAB_PORT = "$($role.p)" } `
    -PassThru -NoNewWindow | Out-Null
}
# 负角色 DECIDE 探针后 Stop-Process 仅这些 PID

# 8 收尾：按 $PidFile 逆序 Stop-Process（vite→proxy→负角色→doctor lab）；保留 $Evidence；失败不重试、不复用 runId
```

`vite.c2-instruction-scope-lab.config.ts`：`proxy["/api"].target="http://127.0.0.1:3410"`，rewrite 去 `/api`。  
live TSX：挂载生产 `InstructionOriginMappingPanel`；**不** mock `fetch`。

## 4. F04 故障与 UI 识别（单一确定契约）

### 4.1 Mapping A503（真实 commit 后仅下游丢响应）

1. Proxy 将 POST A **完整转发**到 3411。  
2. 观察到上游 200，且 SQL `DECIDE_ORIGIN_MAPPING` 收据对应该 `operation_id` **count=1**，当前行 `status=BOUND`。  
3. Proxy **丢弃上游响应体**，对浏览器返回一次 503 + `error.code=INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN`（**proxy 合成客户端可见码**，不冒充服务端授权结论）。  
4. UI（`InstructionOriginMappingPanel.tsx`）：503 → `ClinicApiError` 非 4xx → **保留 pending**；可见文案「原映射操作结果未知…」；`unavailableNotice` 可含服务暂不可用。  
5. 同 `Idempotency-Key`+body 重试 → 上游重放；收据仍 1。

### 4.2 Mapping B409（选定唯一来源：`injectConflictWithoutForward`）

1. 在 A pending 期间浏览器对 B CONFIRM。  
2. Proxy **不转发** B 到 3411，直接 409 + `INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT`。  
3. SQL：B 的 mapping 行与 `DECIDE_ORIGIN_MAPPING` 收据相对基线 **增量 0**。  
4. UI：409 为 definite pre-write（4xx）→ 清该目标 pending 语义按现组件；A pending 仍在；文案可含「本次重试冲突…」类路径仅当重试 A 遇 409。  
5. **不**采用“真实 CAS 或写失败均可”的双轨。

### 4.3 Scope 对称

同 §4.1–4.2，码分别为 `CLINICAL_SCOPE_OUTCOME_UNKNOWN` / `CLINICAL_SCOPE_CAS_CONFLICT`；收据 action=`DECIDE_CLINICAL_SCOPE`；UI「原适用范围操作结果未知…」。

### 4.4 跨租户/诊所与负角色

医生 app/Map **保持**。Probe 用错误 `x-tenant-id`/`x-clinic-id` 打 3411 → 拒绝；目标行不变。  
NURSE@3420、ADMIN@3421、FOREIGN_CLINIC_DOCTOR@3422：各自固定 principal；DECIDE → 非 2xx；医生 schema 无副作用。

## 5. F03 同 app gen / proof / stale apply（不可用 400 冒充门禁）

### 5.1 有效 baseline（医生 3411，PG 决策已由浏览器写入）

探针启动前快照（只读接口，见 §5.3）必须满足：

- mapping A：`BOUND` + `currentlyEffective` 语义由 GET 视图反映为可确认权威；  
- scope A：`CONFIRMED` + `effectiveForClinic`；  
- `POST /v1/encounters/enc-c2-lab-1/medication-candidates` → 200；  
- `data.candidates[0].selectable === true`；  
- `data.candidates[0].clinicalGateProof` 存在；  
- `data.outputHash` 等于对去掉 `outputHash` 后的 body 做 canonical hash（与现测试同式）；  
- 无先行 `SAFETY_ENGINE_UNAVAILABLE` / `KNOWLEDGE_UNAVAILABLE` / 空诊断 abstention。

Run/audit 存 **进程内 Map**（标 `IN_MEMORY_RUN_STORE`）；**决策真相**仅 PG。

### 5.2 Apply 请求契约

- URL：`POST /v1/encounters/enc-c2-lab-1/medication-candidates/{candidateId}/apply`  
- Body：**仅** `{ "expectedVersion": <int> }`（`applyBodySchema` L124–126）；**禁止**客户端传 `clinicalGateProof`。  
- Header：新 `Idempotency-Key`；`x-tenant-id`/`x-clinic-id` 为 lab 医师范围。  
- Proof 只来自服务端 **saved candidate**（generate 写入 run 仓储）。

### 5.3 失效场景 → 精确 409 `gate.code`（须到达 `evaluateMedicationCandidateClinicalGate` / suggestion gate，writer=0）

| 场景（仅经现有 mapping/scope 路由改 PG） | 期望 HTTP | 期望 `error.code` |
| --- | --- | --- |
| S1 scope REVOKE 后 apply 原 candidate | 409 | `APPLICABILITY_NOT_ESTABLISHED` |
| S2 mapping REVOKE 后 apply | 409 | `CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED` |
| S3 mapping 换新 platform tuple（revision↑）且 scope 未按新 binding 重确认后 apply | 409 | `APPLICABILITY_MAPPING_BINDING_STALE`（`clinic-platform-clinical-suggestion-gate.ts` L115）或权威不一致时 `CLINICAL_SCOPE_AUTHORITY_MISMATCH`（须在探针日志二选一钉死实测码，设计默认前者若 scope.mapping_revision 仍旧） |
| S4 重新 CONFIRM 映射+scope 使新鲜 proof 可生成后，对 **旧** candidateId apply | 409 | `CLINICAL_GATE_PROOF_MISMATCH`（L194–197） |

每步断言：响应 **不是** 400 `VALIDATION_ERROR`；`applyWriter.commitApplyCalls===0`；草稿/sign 调用 0。  
若缺 `clinicalGateProof` 走 L882 `CLINICAL_GATE_PROOF_MISSING` —— baseline 禁止进入该分支。

### 5.4 同进程只读 snapshot 契约（`probe.mts` 导出）

医生 lab 在 loopback 额外注册 **仅 test-only** 路由（不进生产 `server.ts`）：

- `GET /v1/testing/c2-lab/snapshot` → JSON：`{ runId, role, mappingReceiptCounts, scopeReceiptCounts, lastGeneration: { candidateId, selectable, outputHash, clinicalGateProofHash }, applyWriterCalls, ports }`；**无** password、无完整患者对象、无 Authorization。  
- `POST /v1/testing/c2-lab/snapshot/refresh-sql` → 用 secrets 在 lab 内跑 §3.4 只读 SQL，返回红acted 行列计数与 status/revision。

Probe CLI 只打医生 `http://127.0.0.1:3411`（直连，不经丢响应 proxy），避免污染 fault 计数。

## 6. Synthetic 依赖清单 / Safety

合成：Principal、PG 种子、`clinicalGateway`/`clinicalRecordGateway`、proposer、Map run/audit/receipt、apply spy、drugCatalog、拒绝型 draft、proxy fault。  
**固定** `safetyRulePackProvider`；不卸 Safety。  
不调用：真实 OIDC、Medplum 写、ERP、embedding、外部知识供应商。

## 7. 宣称 / 关闭

最多：`CONNECTED_TRANSPORT_SYNTHETIC_PRINCIPAL_LOCAL_PG`。  
不是 full E2E / 真实 OIDC / 源许可 / 医师签收 / V1 / 生产验收。  
失败只停本 run `$PidFile` 进程；保留 evidence；不重试、不复用 runId。
