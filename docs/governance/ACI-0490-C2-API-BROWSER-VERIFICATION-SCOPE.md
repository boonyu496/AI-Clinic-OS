# ACI-0490 C2：浏览器 → 实际 Integration HTTP → 本地 PG 验收接线范围

状态：`DRAFT` / **设计 only**（owner 额外且仅 1 轮文档修订，对齐 VR049004 F02A/F02B/F04；ordinary3 已尽）。  
设计父：`26d608f731b68eb42f267fcf269b3bd698c35b4c`。  
**不授权**实现/启动/SQL/OIDC/医师·来源许可/release；不虚构 PASS。  
ACI0488/0489 业务额度 **0**；本额外 design namespace **用尽后若仍 FAIL 不得再修**。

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
  "prepRoot": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-prep/<runId>",
  "configPath": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-prep/<runId>/c2-instruction-scope-lab.config.json",
  "secretsPath": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-prep/<runId>/c2-instruction-scope-lab.secrets.json",
  "execRoot": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-exec/<runId>",
  "evidenceDir": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-exec/<runId>/evidence",
  "pidFile": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-exec/<runId>/owned-pids.json",
  "streamDir": "D:/Temp/ai-clinic-os-tests/aci0490-c2lab-exec/<runId>/child-streams",
  "proposalDeadlineUtc": "<ISO8601>",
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

**F02A 目录生命周期（prep ≠ exec，互不矛盾）：**

1. **外部 prep（人手/离线准备，可先于执行存在）：** `prepRoot=<.../aci0490-c2lab-prep/<runId>>` 下放置 `config.json` + `secrets.json` 原件；旧失败/旧准备根 **保留不删**。  
2. **新鲜执行根（启动前必须不存在）：** `execRoot=<.../aci0490-c2lab-exec/<runId>>`、`evidenceDir`、`pidFile`、`streamDir`、`execRoot/tmp` — preflight 要求整棵 `execRoot` **尚不存在**；通过后创建；**禁止** `-Force` 复用已跑过的 exec。  
3. 同一 `runId` 绑定 exact source + proposal + `proposalDeadlineUtc`；已存在同 `runId` 的 `execRoot` → 换新 `runId`，不得覆盖。  
4. `C2_LAB_CONFIG`/`C2_LAB_SECRETS` 指向 **prep** 绝对路径；孩子 TEMP/TMP 与日志写入 **exec**。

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

### 3.5 Windows 子进程契约（F02B；ProcessStartInfo；helper 仅 inline 已允许文件）

变量：`$PrepRoot/$Config/$Secrets`（prep）；`$ExecRoot/$Evidence/$PidFile/$StreamDir`（exec）；`$Deadline=[datetime]::Parse($cfg.proposalDeadlineUtc)`。

**Preflight（失败即停）：** `$ExecRoot` **不存在**；`$Config`+`$Secrets` **已在 prep 存在**；HEAD=冻结 exact；端口空闲；E/RAM/C/D；`UtcNow < $Deadline`。然后创建 `$ExecRoot/$Evidence/$StreamDir/$ExecRoot\tmp`（无 `-Force` 覆盖）。

```powershell
function Start-C2LabChild([string]$WorkDir,[string]$FileName,[string[]]$ArgList,[hashtable]$EnvMap,[string]$Identity,[int]$Port) {
  $psi = [Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $FileName; foreach ($a in $ArgList) { [void]$psi.ArgumentList.Add($a) }
  $psi.WorkingDirectory = $WorkDir
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
  $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $psi.Environment.Clear()
  foreach ($k in @("SystemRoot","windir","ComSpec","PATHEXT","PROCESSOR_ARCHITECTURE","NUMBER_OF_PROCESSORS","USERPROFILE","HOMEDRIVE","HOMEPATH","PUBLIC")) {
    $v = [Environment]::GetEnvironmentVariable($k,"Machine"); if (-not $v) { $v = [Environment]::GetEnvironmentVariable($k,"User") }
    if ($v) { $psi.Environment[$k] = $v }
  }
  $psi.Environment["PATH"] = Split-Path $FileName -Parent
  $psi.Environment["TEMP"] = "$ExecRoot\tmp"; $psi.Environment["TMP"] = "$ExecRoot\tmp"
  $psi.Environment["C2_LAB_CONFIG"] = $Config
  foreach ($key in $EnvMap.Keys) { $psi.Environment[$key] = [string]$EnvMap[$key] }
  $proc = [Diagnostics.Process]::Start($psi)
  # OS 创建时间（非墙钟 now）：StartTime UTC
  $osStart = $proc.StartTime.ToUniversalTime().ToString("o")
  $outPath = Join-Path $StreamDir "$Identity-$($proc.Id).stdout.log"
  $errPath = Join-Path $StreamDir "$Identity-$($proc.Id).stderr.log"
  # 异步排水，防管道填满死锁；有界+脱敏；单文件硬顶 2MiB
  $bound = 2MB
  $drain = {
    param($path,$line,$max)
    if (-not $line) { return }
    $len = 0; if (Test-Path $path) { $len = (Get-Item $path).Length }
    if ($len -ge $max) { return }
    Add-Content -Path $path -Value ($line -replace '(?i)(password|authorization|bearer)\S*','[REDACTED]')
  }
  Register-ObjectEvent $proc OutputDataReceived -MessageData @{p=$outPath;b=$bound;d=$drain} -Action {
    & $Event.MessageData.d $Event.MessageData.p $EventArgs.Data $Event.MessageData.b
  } | Out-Null
  Register-ObjectEvent $proc ErrorDataReceived -MessageData @{p=$errPath;b=$bound;d=$drain} -Action {
    & $Event.MessageData.d $Event.MessageData.p $EventArgs.Data $Event.MessageData.b
  } | Out-Null
  $proc.BeginOutputReadLine(); $proc.BeginErrorReadLine()
  $row = [pscustomobject]@{
    pid=$proc.Id; identity=$Identity; fileName=$FileName; args=$ArgList; workDir=$WorkDir; port=$Port;
    osStartTimeUtc=$osStart; runId=$RunId; stdout=$outPath; stderr=$errPath
  }
  $rows = @((Get-Content $PidFile -Raw | ConvertFrom-Json)); if (-not $rows) { $rows=@() }; $rows += $row
  ($rows | ConvertTo-Json -Depth 6) | Set-Content $PidFile -Encoding utf8
  # 保留 $proc 句柄于会话表 $Owned[$Identity]=$proc（实现用）；禁止 Out-Null 丢弃
  return $proc
}

function Wait-C2LabChild([Diagnostics.Process]$Proc) {
  $ms = [math]::Max(0, [int]($Deadline - [datetime]::UtcNow).TotalMilliseconds)
  if (-not $Proc.WaitForExit($ms)) { throw "child wait exceeded proposalDeadlineUtc" }
  return $Proc.ExitCode
}

function Stop-C2LabChildIfOwned($row, [Diagnostics.Process]$Handle) {
  # 优先用持有句柄；否则 Get-Process -Id
  $live = if ($Handle -and -not $Handle.HasExited) { $Handle } else { Get-Process -Id $row.pid -EA SilentlyContinue }
  if (-not $live) { return }
  $pathOk = ($live.Path -eq $row.fileName)
  $startOk = ($live.StartTime.ToUniversalTime().ToString("o") -eq $row.osStartTimeUtc)
  $cwdOk = $true  # 若 OS 暴露 CommandLine：须含每个 expected argv 片段且 WorkingDirectory 记录=$row.workDir
  if ($env:C2_LAB_VERIFY_CMDLINE -eq "1") {
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$($row.pid)").CommandLine
    foreach ($a in $row.args) { if ($cmd -notlike "*$a*") { $cwdOk = $false } }
  }
  if ($row.runId -ne $RunId -or -not $pathOk -or -not $startOk -or -not $cwdOk) { return } # PID 复用/不符 → 不杀
  $live.Kill(); $live.WaitForExit(5000)
}

# … seed/doctor/proxy/vite/probe/neg 调用同前序身份列表；Wait-C2LabChild 用于 seed/probe …
# finally：逆序 vite→proxy→neg→probe→doctor→seed，对每行 Stop-C2LabChildIfOwned；保留 evidence；不重试不复用 execRoot
```

保持：Hidden、`Environment.Clear`+白名单、每孩子立即 PidFile 回执、负角色独立端口、医生不重启。  
`vite`：绝对 `node.exe` + 绝对 `vite.js`（不用 corepack）。

## 4. F04 故障与 UI 识别（单一确定契约）

### 4.0 医生 loopback 收据观察（proxy **无** PG secret；F04 规范化 payload）

仅在 `serve-c2-instruction-scope-lab.mts` 注册 test-only：  
`POST http://127.0.0.1:3411/v1/testing/c2-lab/receipt-observation/verify`  
timeout = `fault.observationTimeoutMs`（2000）。

请求：

```json
{
  "runId": "<frozen>",
  "family": "ORIGIN_MAPPING",
  "operationId": "<Idempotency-Key>",
  "rawBodySha256": "<sha256 of exact HTTP body bytes for replay equality only>",
  "requestBody": { }
}
```

**禁止**请求内覆盖 tenant/clinic（忽略 body 内若有的 tenant 字段）。服务端只用冻结配置的 `tenantId`/`clinicId`/`runId`。

**步骤（与 store 一致，禁止对 raw HTTP body 直接 hash 当 receipt）：**

1. Schema 校验 `requestBody` 形状（对齐 route decide body：mapping 的 `knowledgeReleaseId,instructionId,decision,expectedRevision` + CONFIRM 时 `sourceId,versionId,contentSha256`；REVOKE 时后三者缺省按 store 传入 `null`。scope：`decision,expectedRevision` + CONFIRM 时 `expectedMappingRevision,expectedInstructionStructuredContentSha256,expectedReviewedBy,expectedReviewedAt,indicationIcd10Codes`；REVOKE 时后列 `null`）。失败 → `ok:false`，不查库。  
2. **ORIGIN_MAPPING**（同 `clinic-instruction-origin-mapping-store.ts` L683–694）：

```ts
const payload = clinicInstructionOriginMappingOperationPayload({
  tenantId: frozen.tenantId,       // 冻结配置
  clinicId: frozen.clinicId,
  knowledgeReleaseId,
  instructionId,
  decision,                        // CONFIRM|REVOKE
  expectedRevision,
  sourceId,                        // CONFIRM: string; REVOKE: null
  versionId,                       // 同上
  contentSha256,                   // 同上
});
// payload 字段顺序/内容由 domain L269–291 固定，并注入 catalogKind=PLATFORM_PRODUCT_INSTRUCTION
const payloadHash = hashClinicInstructionOriginMappingPayload(payload);
```

3. **CLINICAL_SCOPE**（同 store L1152–1167）：

```ts
const payload = clinicProductInstructionClinicalScopeOperationPayload({
  tenantId: frozen.tenantId,
  clinicId: frozen.clinicId,
  knowledgeReleaseId,
  instructionId,
  decision,
  expectedRevision,
  expectedMappingRevision,                         // CONFIRM: number; REVOKE: null
  expectedInstructionStructuredContentSha256,      // CONFIRM: string; REVOKE: null
  expectedReviewedBy,                              // CONFIRM: string; REVOKE: null
  expectedReviewedAt,                              // CONFIRM: string; REVOKE: null
  indicationIcd10Codes,                            // CONFIRM: string[]; REVOKE: null
});
// domain L253–281：若 indicationIcd10Codes 非 null，内部 normalizeScopeIndicationCodes
// （trim+UPPER+去空+Set+sort，L187–194）；为 null 则保持 null
const payloadHash = hashClinicProductInstructionClinicalScopePayload(payload);
```

4. 固定 SQL：按 `operationId`+`action`（`DECIDE_ORIGIN_MAPPING` / `DECIDE_CLINICAL_SCOPE`）读 receipt 的 `payload_hash` 与 count；再读当前投影 `status,revision[,mapping_revision],correlation_id`。无任意 SQL。  
5. 成功当且仅当：`count===1` 且库中 `payload_hash===payloadHash`（步骤 2/3）。`rawBodySha256` **只**存证/同字节重试比对，**不得**与 `payload_hash` 相等断言。  
6. 响应仅：`{ ok, runId, tenantId, clinicId, family, operationId, action, payloadHash, count, status, revision, correlationId }`（禁 `result_json`/密钥）。失败/超时 → proxy fail-closed，不丢下游、不重试、不伪造。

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
ACI0490 普通设计 3 轮 + owner 额外设计 1 轮均已用尽；若仍 FAIL 只保留报告交裁决，**不得再修**；0488/0489 业务额度仍 0。
