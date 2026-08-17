[CmdletBinding()]
param(
  [string]$PostgresImage = 'postgres:16-alpine'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$RepositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$ServiceDirectory = Join-Path $RepositoryRoot 'services\integration'
$MigrationDirectory = Join-Path $ServiceDirectory 'migrations'
$TemporaryMigration = Join-Path $MigrationDirectory '9999_aci0105_intentional_failure.sql'
$EvidenceDirectory = Join-Path $RepositoryRoot '.agents\work-items\evidence'
$EvidencePath = Join-Path $EvidenceDirectory 'ACI-0105-isolated-postgres-verification.json'
$ContainerName = "aci0105-isolated-postgres-$PID"
$Alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.ToCharArray()
$Password = -join (1..32 | ForEach-Object { $Alphabet | Get-Random })
$OriginalDatabaseUrl = $env:DATABASE_URL
$StartedContainer = $false
$TemporaryMigrationCreated = $false
$Cleanup = [ordered]@{
  container_removed = $false
  temporary_migration_removed = $false
}
$Results = [ordered]@{
  first_migration_run = $false
  second_migration_run = $false
  migration_ledger_idempotent = $false
  encounter_scope_unique_constraint = $false
  audit_schema_minimized = $false
  failed_migration_rolled_back = $false
}
$Failure = $null

function Invoke-Psql {
  param(
    [Parameter(Mandatory = $true)][string]$Sql,
    [switch]$ExpectFailure
  )

  if ($ExpectFailure) {
    # PostgreSQL 对预期的唯一约束冲突写入 stderr。Windows PowerShell 会在全局 Stop 策略下
    # 将该 stderr 流提升为终止错误；此处仅在该调用范围内降级，并只依进程退出码断言。
    $previousErrorActionPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      $null = $Sql | & docker exec -i -e "PGPASSWORD=$Password" $ContainerName psql -X -v ON_ERROR_STOP=1 -U aci0105 -d aci0105 -q -t -A 2>$null
      $expectedFailureExitCode = $LASTEXITCODE
    }
    finally {
      $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($expectedFailureExitCode -eq 0) {
      throw '预期 PostgreSQL 命令失败，但命令成功执行。'
    }
    return ''
  }

  $output = $Sql | & docker exec -i -e "PGPASSWORD=$Password" $ContainerName psql -X -v ON_ERROR_STOP=1 -U aci0105 -d aci0105 -q -t -A 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw 'PostgreSQL 验证命令失败。'
  }
  return ($output | Out-String).Trim()
}

function Invoke-Migration {
  Push-Location $ServiceDirectory
  try {
    $env:DATABASE_URL = $script:ConnectionString
    & .\node_modules\.bin\tsx.cmd src\database\migrate.ts
    if ($LASTEXITCODE -ne 0) {
      throw '既有迁移执行器返回失败状态。'
    }
  }
  finally {
    Pop-Location
  }
}

try {
  if (-not (Test-Path (Join-Path $ServiceDirectory 'node_modules\.bin\tsx.cmd'))) {
    throw '未找到集成服务依赖；请先在仓库根目录执行 pnpm install。'
  }
  if (Test-Path $TemporaryMigration) {
    throw '检测到 ACI-0105 临时故障迁移已存在；为防止覆盖现有文件，验证已停止。'
  }

  & docker info | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'Docker 引擎不可用。'
  }

  $existingContainer = & docker ps -a --filter "name=^/$ContainerName$" -q
  if ($existingContainer) {
    throw '检测到同名 ACI-0105 容器；验证已停止。'
  }

  & docker run -d --rm --name $ContainerName --network bridge `
    -e 'POSTGRES_USER=aci0105' `
    -e "POSTGRES_PASSWORD=$Password" `
    -e 'POSTGRES_DB=aci0105' `
    -p '127.0.0.1::5432' `
    $PostgresImage | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw '无法启动隔离 PostgreSQL 容器。'
  }
  $StartedContainer = $true

  $deadline = (Get-Date).AddSeconds(60)
  do {
    & docker exec $ContainerName pg_isready -U aci0105 -d aci0105 | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  if ($LASTEXITCODE -ne 0) {
    throw '隔离 PostgreSQL 容器未在 60 秒内就绪。'
  }

  $portMapping = (& docker port $ContainerName 5432/tcp | Select-Object -First 1).Trim()
  if ($portMapping -notmatch '^127\.0\.0\.1:(\d+)$') {
    throw '容器端口未严格绑定到 127.0.0.1；验证已停止。'
  }
  $port = $Matches[1]
  $ConnectionString = "postgresql://aci0105:$Password@127.0.0.1:$port/aci0105"

  Invoke-Migration
  $Results.first_migration_run = $true
  $firstLedgerCount = [int](Invoke-Psql -Sql 'SELECT COUNT(*) FROM integration_schema_migration;')
  if ($firstLedgerCount -ne 2) {
    throw '首次迁移后迁移账本记录数不是 2。'
  }

  Invoke-Migration
  $Results.second_migration_run = $true
  $secondLedgerCount = [int](Invoke-Psql -Sql 'SELECT COUNT(*) FROM integration_schema_migration;')
  if ($secondLedgerCount -ne $firstLedgerCount) {
    throw '第二次迁移改变了迁移账本；幂等性验证失败。'
  }
  $Results.migration_ledger_idempotent = $true

  $testInsert = @'
INSERT INTO encounter_note_draft (
  id, tenant_id, clinic_id, encounter_id, patient_id, version, author_id,
  subjective, content_hash, idempotency_key_hash, last_correlation_id
) VALUES (
  '00000000-0000-0000-0000-000000000101', 'tenant-aci0105', 'clinic-aci0105',
  'encounter-aci0105', 'patient-synthetic-aci0105', 1, 'clinician-aci0105',
  'synthetic test only', repeat('a', 64), repeat('b', 64), 'correlation-aci0105'
);
'@
  Invoke-Psql -Sql $testInsert | Out-Null

  $duplicateInsert = @'
INSERT INTO encounter_note_draft (
  id, tenant_id, clinic_id, encounter_id, patient_id, version, author_id,
  objective, content_hash, idempotency_key_hash, last_correlation_id
) VALUES (
  '00000000-0000-0000-0000-000000000102', 'tenant-aci0105', 'clinic-aci0105',
  'encounter-aci0105', 'patient-synthetic-aci0105', 1, 'clinician-aci0105',
  'synthetic duplicate test only', repeat('c', 64), repeat('d', 64), 'correlation-aci0105'
);
'@
  Invoke-Psql -Sql $duplicateInsert -ExpectFailure | Out-Null
  $Results.encounter_scope_unique_constraint = $true

  $auditColumns = Invoke-Psql -Sql "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clinical_audit_event' ORDER BY ordinal_position;"
  foreach ($forbiddenColumn in @('subjective', 'objective', 'assessment', 'plan', 'content', 'note_body')) {
    if ($auditColumns -split "`r?`n" -contains $forbiddenColumn) {
      throw "clinical_audit_event 不应包含病历正文字段：$forbiddenColumn"
    }
  }
  foreach ($requiredColumn in @('content_hash', 'idempotency_key_hash', 'tenant_id', 'clinic_id', 'encounter_id')) {
    if ($auditColumns -split "`r?`n" -notcontains $requiredColumn) {
      throw "clinical_audit_event 缺少所需最小化审计字段：$requiredColumn"
    }
  }
  $Results.audit_schema_minimized = $true

  $temporaryMigrationContent = @'
CREATE TABLE aci0105_rollback_probe (
  id INTEGER PRIMARY KEY
);
SELECT 1 / 0;
'@
  [System.IO.File]::WriteAllText($TemporaryMigration, $temporaryMigrationContent, (New-Object System.Text.UTF8Encoding($false)))
  $TemporaryMigrationCreated = $true

  $migrationFailureObserved = $false
  try {
    Invoke-Migration
  }
  catch {
    $migrationFailureObserved = $true
  }
  if (-not $migrationFailureObserved) {
    throw '故意失败迁移未失败。'
  }

  if ((Invoke-Psql -Sql "SELECT to_regclass('public.aci0105_rollback_probe') IS NULL;") -ne 't') {
    throw '故意失败迁移后临时表仍存在；事务回滚失败。'
  }
  if ((Invoke-Psql -Sql "SELECT COUNT(*) FROM integration_schema_migration WHERE name = '9999_aci0105_intentional_failure.sql';") -ne '0') {
    throw '故意失败迁移后迁移账本仍有记录；事务回滚失败。'
  }
  $Results.failed_migration_rolled_back = $true

  $Succeeded = $true
  Write-Output 'ACI-0105 PASS: 隔离 PostgreSQL 迁移、幂等、约束、审计最小化及回滚验证全部通过。'
}
catch {
  $Succeeded = $false
  $Failure = $_.Exception.Message
  throw
}
finally {
  if ($null -eq $Succeeded) { $Succeeded = $false }

  if (Test-Path $TemporaryMigration) {
    Remove-Item -Force $TemporaryMigration
    $Cleanup.temporary_migration_removed = $true
  }
  elseif (-not $TemporaryMigrationCreated) {
    $Cleanup.temporary_migration_removed = $true
  }

  if ($StartedContainer) {
    & docker rm -f $ContainerName 2>$null | Out-Null
    $Cleanup.container_removed = ($LASTEXITCODE -eq 0)
  }
  else {
    $Cleanup.container_removed = $true
  }

  $env:DATABASE_URL = $OriginalDatabaseUrl
  New-Item -ItemType Directory -Force -Path $EvidenceDirectory | Out-Null
  $evidence = [ordered]@{
    schema_version = '1.0.0'
    work_item_id = 'ACI-0105'
    classification = 'NO_PATIENT_DATA'
    executed_at_utc = (Get-Date).ToUniversalTime().ToString('o')
    result = if ($Succeeded) { 'PASS' } else { 'FAIL' }
    isolation = [ordered]@{
      container_name_prefix = 'aci0105-isolated-postgres-'
      image = $PostgresImage
      port_binding = '127.0.0.1:random -> 5432/tcp'
      data = 'synthetic only'
      external_databases = 'not used'
    }
    results = $Results
    cleanup = $Cleanup
    failure_summary = $Failure
  }
  [System.IO.File]::WriteAllText($EvidencePath, ($evidence | ConvertTo-Json -Depth 6), (New-Object System.Text.UTF8Encoding($false)))
}

if (-not $Succeeded) {
  exit 1
}
