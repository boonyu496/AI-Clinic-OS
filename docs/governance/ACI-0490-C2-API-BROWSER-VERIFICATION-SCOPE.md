# ACI-0490 C2：浏览器 → 实际 Integration HTTP → 本地 PG 验收接线范围

状态：`DRAFT` / **设计 only**（cycle3 最后一轮普通设计，对齐 VR049003 F02–F04；F01 已关闭）。  
设计父：`a870fa6c7b96da4029e8844ed99e9832997a4228`。  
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
    "observationTimeoutMs": 2000,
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

### 3.5 Windows 子进程契约（ProcessStartInfo；可 inline 于 `serve-c2-instruction-scope-lab.mts` 旁的同一允许文件内 helper，或 `c2-instruction-scope-lab.probe.mts` 启动器段落——**不**新增未审路径）

**Preflight（失败即停，不创建目录复用）：**

1. `$RunDir` / `$Evidence` / `$PidFile` **必须尚不存在**（`Test-Path` 为 false）；禁止 `New-Item -Force` 覆盖旧 run。  
2. `git rev-parse HEAD`（只读）= 设计冻结 exact；`$Config`/`$Secrets` 文件已由操作者放入且 `secrets` 不在 `evidence` 子树。  
3. 端口 `3410,3411,3420,3421,3422,5190` 均空闲；E≥20 / RAM≥2 / C≥3 / D≥10；提案未过期。  
4. 解析绝对 `node.exe`：`(Get-Command node).Source`；Vite 入口绝对路径：`$RepoRoot\apps\doctor-web\node_modules\vite\bin\vite.js`（**直接** `node.exe <vite.js> ...`，不用 `corepack`/`pnpm` shim）。

**启动子进程（每个孩子立即写回执，含负角色；禁止管道 `Out-Null`）：**

```powershell
# 实现须等价于 System.Diagnostics.ProcessStartInfo；可 inline 于已允许 lab/probe 文件
function Start-C2LabChild([string]$WorkDir, [string]$FileName, [string[]]$ArgList, [hashtable]$EnvMap, [string]$Identity, [int]$Port) {
  $psi = [System.Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $FileName
  foreach ($a in $ArgList) { [void]$psi.ArgumentList.Add($a) }
  $psi.WorkingDirectory = $WorkDir
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.Environment.Clear()
  foreach ($k in @(
      "SystemRoot","windir","ComSpec","PATHEXT","PROCESSOR_ARCHITECTURE",
      "NUMBER_OF_PROCESSORS","USERPROFILE","HOMEDRIVE","HOMEPATH","PUBLIC"
    )) {
    $v = [Environment]::GetEnvironmentVariable($k, "Machine")
    if (-not $v) { $v = [Environment]::GetEnvironmentVariable($k, "User") }
    if ($v) { $psi.Environment[$k] = $v }
  }
  $psi.Environment["PATH"] = Split-Path $FileName -Parent
  $psi.Environment["TEMP"] = "$RunDir\tmp"
  $psi.Environment["TMP"]  = "$RunDir\tmp"
  $psi.Environment["C2_LAB_CONFIG"] = $Config
  foreach ($key in $EnvMap.Keys) { $psi.Environment[$key] = [string]$EnvMap[$key] }
  $proc = [System.Diagnostics.Process]::Start($psi)
  $rows = @(Get-Content $PidFile -Raw | ConvertFrom-Json)
  if ($null -eq $rows) { $rows = @() }
  $rows += [pscustomobject]@{
    pid = $proc.Id; identity = $Identity; fileName = $FileName; args = $ArgList;
    workDir = $WorkDir; port = $Port;
    startedAt = (Get-Date).ToUniversalTime().ToString("o"); runId = $RunId
  }
  ($rows | ConvertTo-Json -Depth 5) | Set-Content -Path $PidFile -Encoding utf8
  return $proc
}

# Preflight 已保证 $RunDir 不存在；此处首次创建（禁止 -Force 覆盖已有树）
if (Test-Path $RunDir) { throw "runDir exists — no reuse" }
New-Item -ItemType Directory -Path $RunDir | Out-Null
New-Item -ItemType Directory -Path $Evidence | Out-Null
New-Item -ItemType Directory -Path "$RunDir\tmp" | Out-Null
Set-Content -Path $PidFile -Value "[]" -Encoding utf8

$node = (Get-Command node).Source
try {
  $seed = Start-C2LabChild "$RepoRoot\services\integration" $node @(
    "--import","tsx","$RepoRoot\services\integration\src\testing\live\c2-instruction-scope-lab.seed.mts"
  ) @{ C2_LAB_SECRETS = $Secrets } "seed" 0
  $seed.WaitForExit(); if ($seed.ExitCode -ne 0) { throw "seed failed" }

  $doctor = Start-C2LabChild "$RepoRoot\services\integration" $node @(
    "--import","tsx","$RepoRoot\services\integration\src\testing\live\serve-c2-instruction-scope-lab.mts"
  ) @{ C2_LAB_SECRETS = $Secrets; C2_LAB_ROLE = "DOCTOR_PHYSICIAN"; C2_LAB_PORT = "3411" } "doctor-lab" 3411

  $proxy = Start-C2LabChild "$RepoRoot\services\integration" $node @(
    "--import","tsx","$RepoRoot\services\integration\src\testing\live\c2-lab-response-drop-proxy.mts"
  ) @{ } "drop-proxy" 3410

  $viteJs = "$RepoRoot\apps\doctor-web\node_modules\vite\bin\vite.js"
  $vite = Start-C2LabChild "$RepoRoot\apps\doctor-web" $node @(
    $viteJs,"--config","$RepoRoot\apps\doctor-web\e2e\fixtures\vite.c2-instruction-scope-lab.config.ts",
    "--host","127.0.0.1","--port","5190","--strictPort"
  ) @{ VITE_CLINIC_TENANT_ID = "ten-c2-lab"; VITE_CLINIC_ID = "cli-c2-lab" } "vite-ui" 5190

  # 浏览器操作（§4）后：
  $probe = Start-C2LabChild "$RepoRoot\services\integration" $node @(
    "--import","tsx","$RepoRoot\services\integration\src\testing\live\c2-instruction-scope-lab.probe.mts"
  ) @{ C2_LAB_SECRETS = $Secrets } "probe" 0
  $probe.WaitForExit(); if ($probe.ExitCode -ne 0) { throw "probe failed" }

  $negProcs = @()
  foreach ($r in @(
      @{ id="nurse-lab"; role="NURSE"; port=3420 },
      @{ id="admin-lab"; role="CLINIC_ADMIN"; port=3421 },
      @{ id="foreign-doctor-lab"; role="FOREIGN_CLINIC_DOCTOR"; port=3422 }
    )) {
    $neg = Start-C2LabChild "$RepoRoot\services\integration" $node @(
      "--import","tsx","$RepoRoot\services\integration\src\testing\live\serve-c2-instruction-scope-lab.mts"
    ) @{ C2_LAB_SECRETS = $Secrets; C2_LAB_ROLE = $r.role; C2_LAB_PORT = "$($r.port)" } $r.id $r.port
    $negProcs += $neg
  }
  # 负角色 DECIDE 探针（HTTP→各固定 port）完成后落入 finally
}
finally {
  $rows = @(Get-Content $PidFile -Raw | ConvertFrom-Json)
  foreach ($row in ($rows | Sort-Object { switch ($_.identity) {
      "vite-ui" {0}; "drop-proxy" {1}; "nurse-lab" {2}; "admin-lab" {3};
      "foreign-doctor-lab" {4}; "probe" {5}; "doctor-lab" {6}; "seed" {7}; default {8}
    } })) {
    $p = Get-Process -Id $row.pid -ErrorAction SilentlyContinue
    if (-not $p) { continue }
    if ($p.Path -ne $row.fileName -and $p.Path -ne $node) { continue } # identity 不匹配则不杀
    if ($row.runId -ne $RunId) { continue }
    Stop-Process -Id $row.pid -ErrorAction SilentlyContinue  # 不用 -Force 杀非本回执进程
  }
  # 保留 $Evidence；不重试；不复用 $RunDir
}
```

`vite.c2-instruction-scope-lab.config.ts`：`proxy["/api"].target="http://127.0.0.1:3410"`，rewrite 去 `/api`。  
live TSX：挂载生产 `InstructionOriginMappingPanel`；**不** mock `fetch`。

## 4. F04 故障与 UI 识别（单一确定契约）

### 4.0 医生 loopback 收据观察（proxy **无** PG secret）

仅在 `serve-c2-instruction-scope-lab.mts`（已允许文件）注册 test-only 路由，**不**进生产 `server.ts`：

`POST http://127.0.0.1:3411/v1/testing/c2-lab/receipt-observation/verify`

请求（proxy 在持有已转发 body 后调用；timeout **2000ms**）：

```json
{
  "runId": "<frozen>",
  "tenantId": "ten-c2-lab",
  "clinicId": "cli-c2-lab",
  "family": "ORIGIN_MAPPING",
  "operationId": "<Idempotency-Key>",
  "requestBody": { }
}
```

`family` 白名单仅 `ORIGIN_MAPPING` | `CLINICAL_SCOPE`。  
服务端：校验 `runId/tenantId/clinicId` 与进程冻结配置完全一致；用域内既有 `hashClinicInstructionOriginMappingPayload` / scope 对应 hash 对 `requestBody` 算 `payloadHash`；只跑固定 SQL（无任意 query/路径/角色覆盖）：

- ORIGIN_MAPPING → `clinic_instruction_origin_mapping_operation_receipt` 且 `action='DECIDE_ORIGIN_MAPPING'`；并读 `clinic_instruction_origin_mapping` 的 `status,revision,correlation_id`（按 instruction_id from body）。  
- CLINICAL_SCOPE → `..._clinical_scope_operation_receipt` 且 `action='DECIDE_CLINICAL_SCOPE'`；并读 scope 表 `status,revision,mapping_revision,correlation_id`。

成功响应（**禁止** `result_json` / 密钥 / 患者字段）：

```json
{
  "ok": true,
  "runId": "...",
  "tenantId": "ten-c2-lab",
  "clinicId": "cli-c2-lab",
  "family": "ORIGIN_MAPPING",
  "operationId": "...",
  "action": "DECIDE_ORIGIN_MAPPING",
  "payloadHash": "<64-hex>",
  "count": 1,
  "status": "BOUND",
  "revision": 1,
  "correlationId": "..."
}
```

`count≠1`、hash 不匹配、超时、run 不符 → `ok:false`；proxy **fail-closed**，不丢弃响应、不重试、不伪造 commit。

### 4.1 Mapping A503（上游已提交 + 观察通过后才丢下游一次）

1. Proxy 将 POST A **完整转发**到 3411，缓冲上游完整响应。  
2. 上游 status **必须为 200**。  
3. Proxy 用同一 `Idempotency-Key` + **原请求 body** 调 §4.0 verify（`family=ORIGIN_MAPPING`）；须 `ok=true` 且 `count=1` 且 `action=DECIDE_ORIGIN_MAPPING` 且返回 `payloadHash` 与 body 派生 hash 一致，且 `status=BOUND`。  
4. **仅此时** 对浏览器丢弃上游体，改写一次 503 + `error.code=INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN`（proxy 客户端可见码，非 IAM 证明）。  
5. UI：503 → 保留 pending；文案「原映射操作结果未知…」。  
6. 同 key+body 重试 → 上游重放；收据 `count` 仍 1。

### 4.2 Mapping B409（`injectConflictWithoutForward`）

1. A pending 时浏览器 POST B。  
2. Proxy **不转发** B；直接 409 + `INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT`。  
3. 可选：对 B 的 `operationId` 调 verify 期望 `count=0` / `ok:false`；SQL 基线增量 0（行+收据）。  
4. UI 按 4xx pending 语义；医生实例不重启。

### 4.3 Scope 对称

同 §4.1–4.2：`CLINICAL_SCOPE_OUTCOME_UNKNOWN` / `CLINICAL_SCOPE_CAS_CONFLICT`；`family=CLINICAL_SCOPE`；`action=DECIDE_CLINICAL_SCOPE`；UI「原适用范围操作结果未知…」。

### 4.4 跨租户/诊所与负角色

医生 app/Map **保持**。错误 tenant/clinic 头 → 拒绝且行不变。  
NURSE@3420 / ADMIN@3421 / FOREIGN_CLINIC_DOCTOR@3422：各自 PID 回执；DECIDE 非 2xx；无医生 schema 副作用。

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

### 5.3 失效场景（每 S：**先**恢复有效 mapping+scope 并 **各自 generate** 出 `selectable===true` 的 saved baseline，再 **仅**做一处预期 mutation）

| 场景 | 唯一允许的 PG mutation | GET scope 期望 | apply 原 baseline `candidateId` | HTTP | `error.code` |
| --- | --- | --- | --- | --- | --- |
| S1 | scope REVOKE | `effectiveForClinic=false` 或 unbound | 该 S generate 的 candidate | 409 | `APPLICABILITY_NOT_ESTABLISHED` |
| S2 | mapping REVOKE | （mapping 非 BOUND） | 该 S generate 的 candidate | 409 | `CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED` |
| S3 | **同一已 ADOPTED** platform tuple（相同 sourceId/versionId/contentSha256）用 **新** Idempotency-Key + `expectedRevision=当前revision` 再 CONFIRM mapping，使 `mapping.revision`↑；**不**改 adoption、**不**换未纳入 tuple；scope **保持**旧 `mapping_revision` | `computeBindingStillEffective`（store L671–693）因 revision 漂移为 false → 投影 `effectiveForClinic===false`（domain L490–491） | 该 S generate 的 candidate | 409 | **`APPLICABILITY_NOT_ESTABLISHED`**（outer `medication-candidate-clinical-gate.ts` L199–208，在 suggestion gate 之前） |

**S3 不可达说明：** inner `APPLICABILITY_MAPPING_BINDING_STALE`（suggestion-gate L115）在 outer 已因 `effectiveForClinic!==true` 返回后 **不会执行**；设计 **禁止** 接受该 inner 码或 `CLINICAL_SCOPE_AUTHORITY_MISMATCH` 作为 S3 PASS。换未 ADOPTED tuple 会更早 `CLINIC_PLATFORM_ORIGIN_NOT_ADOPTED` —— **禁止**该前置。

| S4 | 在新 baseline generate 后：再 CONFIRM **同一** ADOPTED tuple mapping（revision 再↑）并 **CONFIRM scope** 绑定新 `mappingRevision`（新 op key）；**不**重新 generate | （新 scope 有效） | **旧** baseline `candidateId`（仍持旧 `clinicalGateProof`） | 409 | `CLINICAL_GATE_PROOF_MISMATCH`（suggestion-gate L194–197） |

每步：body 仅 `{expectedVersion}`；**不是** 400 validation；非权限/Safety 早退；`commitApplyCalls===0`；draft/sign 0。缺 proof 的 `CLINICAL_GATE_PROOF_MISSING` 不得充当本表 PASS。

### 5.4 附加只读 snapshot（probe；与 §4.0 observation 分离）

`GET /v1/testing/c2-lab/snapshot` → `{ runId, role, lastGeneration:{ candidateId, selectable, outputHash, clinicalGateProofHash }, applyWriterCalls, ports }`（无密钥/患者）。  
Probe 只直连 `127.0.0.1:3411`，不经 3410 proxy。

## 6. Synthetic 依赖清单 / Safety

合成：Principal、PG 种子、`clinicalGateway`/`clinicalRecordGateway`、proposer、Map run/audit/receipt、apply spy、drugCatalog、拒绝型 draft、proxy fault。  
**固定** `safetyRulePackProvider`；不卸 Safety。  
不调用：真实 OIDC、Medplum 写、ERP、embedding、外部知识供应商。

## 7. 宣称 / 关闭

最多：`CONNECTED_TRANSPORT_SYNTHETIC_PRINCIPAL_LOCAL_PG`。  
不是 full E2E / 真实 OIDC / 源许可 / 医师签收 / V1 / 生产验收。  
失败只停本 run `$PidFile` 内 identity 校验通过的孩子；保留 evidence；不重试、不复用 runId。  
**ACI0490 普通设计 3 轮已用尽**；若仍 FAIL 只保留报告交裁决，**不再自动续修**；0488/0489 业务额度仍 0。
