# AI Clinic OS — 2026-08-24 Demo Runbook

> **Scope:** development-only, synthetic-data, draft-only demonstration. This runbook does not authorize production medical use, formal clinical signing, formal diagnosis confirmation, or formal prescription signing.

## 1. Freeze and operating contract

Run only from the authoritative worktree and first prove all three conditions:

```powershell
Set-Location 'D:\chengxu\_worktrees\p0-evidence-closure'
git rev-parse HEAD
git branch --show-current
git status --short
```

Expected baseline: `23cd6f21074da2866df4eada2eef73ea7d77f385` on `delivery/p0-evidence-closure`, with no `git status --short` output.

Use only these frozen runtime endpoints:

| Component | Contract |
|---|---|
| Integration | `http://127.0.0.1:3001` |
| Integration live / ready | `http://127.0.0.1:3001/health/live` and `/health/ready` |
| Doctor Web | `http://localhost:5173` |
| Doctor Web API proxy | `http://127.0.0.1:3001` |
| Historical port `4310` | Do not use; historical evidence only. |

## 2. Prerequisites and development identity

Use Node.js 22.12+ (or 24+), pnpm 11, Docker Desktop, and the repository dependencies. Create a local, untracked run environment file from `.env.example`; never commit it and never place real patient data, production credentials, or secrets in it.

For this development-only draft demo, the environment must provide `DEVELOPMENT_TENANT_ID`, `DEVELOPMENT_CLINIC_ID`, and `DEVELOPMENT_CLINICIAN_ID`. The application uses the development principal resolver; no browser login is expected. Draft-write enablement is development-only and must remain separate from any formal clinical action.

### 2.1 P0 synthetic clinical gateway prerequisites

The P0 synthetic Demo uses the local test clinical gateway path, not the Medplum production path. Before starting either Demo Run, set the following development-only values in `.demo-run.env`:

```dotenv
DEVELOPMENT_TEST_CLINICAL_GATEWAY=true
DEVELOPMENT_CLINICAL_WRITES=true
DATABASE_URL=postgresql://clinic_dev:change-me-local-only@127.0.0.1:5432/clinic_integration
DEVELOPMENT_TENANT_ID=tenant-local
DEVELOPMENT_CLINIC_ID=clinic-local
DEVELOPMENT_CLINICIAN_ID=clinician-test
```

`DEVELOPMENT_TEST_CLINICAL_GATEWAY=true` selects `LocalTestClinicalGateway`. This is a synthetic development dependency and MUST NOT be treated as, or used as, the Medplum production path. `DEVELOPMENT_CLINICAL_WRITES=true` enables development-only draft persistence and requires `DATABASE_URL`, `DEVELOPMENT_TENANT_ID`, `DEVELOPMENT_CLINIC_ID`, and `DEVELOPMENT_CLINICIAN_ID`. Do not set these flags in production; formal clinical actions remain blocked.

The synthetic clinical identifiers are fixed by the local test clinical gateway:

| Entity | Identifier |
|---|---|
| Patient | `patient-test` |
| Encounter | `encounter-test` |
| Display clinician | `clinician-test` |

## 3. Fresh PostgreSQL policy

`FRESH_VOLUME_PER_RUN = TRUE`.

Each run uses a distinct Docker Compose project name so Compose creates a distinct `clinic-postgres-data` volume for that project. Do not reuse a previous project name or volume. Do not delete the volume after the run; retain it as evidence.

| Run | Compose project name | Expected PostgreSQL volume scope |
|---|---|---|
| Run 1 | `ai-clinic-demo-run1` | `ai-clinic-demo-run1_clinic-postgres-data` |
| Run 2 | `ai-clinic-demo-run2` | `ai-clinic-demo-run2_clinic-postgres-data` |

Before a run, create a local environment file and use the project name consistently in every Compose command:

```powershell
Copy-Item .env.example .demo-run.env
# Set development-only values in .demo-run.env; do not commit this file.
# Confirm DATABASE_URL resolves to the PostgreSQL service exposed on 127.0.0.1:5432.
```

If either project name already exists, stop and report a stale-state blocker. Do not reuse it.

## 4. Run 1 — fresh cold start

### 4.1 PostgreSQL and dependencies

```powershell
docker compose --project-name ai-clinic-demo-run1 --env-file .demo-run.env -f infra/docker/compose.dev.yml up -d
docker compose --project-name ai-clinic-demo-run1 --env-file .demo-run.env -f infra/docker/compose.dev.yml ps
```

Proceed only when PostgreSQL reports healthy. The compose file also starts Redis and MinIO as development dependencies.

### 4.2 Migrations

Migration environment and Integration runtime environment are separate process environments. Loading `.demo-run.env` for the migration command does not automatically propagate those variables to a later, separately opened Integration terminal.

In the migration terminal, explicitly load or set the following development-only variables before running the migration:

```powershell
$env:DATABASE_URL = 'postgresql://clinic_dev:change-me-local-only@127.0.0.1:5432/clinic_integration'
$env:DEVELOPMENT_TEST_CLINICAL_GATEWAY = 'true'
$env:DEVELOPMENT_CLINICAL_WRITES = 'true'
$env:DEVELOPMENT_TENANT_ID = 'tenant-local'
$env:DEVELOPMENT_CLINIC_ID = 'clinic-local'
$env:DEVELOPMENT_CLINICIAN_ID = 'clinician-test'
corepack pnpm --filter @ai-clinic/integration run db:migrate
```

The expected migration set is `0001` through `0005`. Stop on any migration failure or checksum mismatch.

### 4.3 Integration

In the dedicated Integration terminal, explicitly load the same runtime environment before starting the process. Do not rely on variables set in the migration terminal, because a new terminal does not inherit them:

```powershell
$env:DATABASE_URL = 'postgresql://clinic_dev:change-me-local-only@127.0.0.1:5432/clinic_integration'
$env:DEVELOPMENT_TEST_CLINICAL_GATEWAY = 'true'
$env:DEVELOPMENT_CLINICAL_WRITES = 'true'
$env:DEVELOPMENT_TENANT_ID = 'tenant-local'
$env:DEVELOPMENT_CLINIC_ID = 'clinic-local'
$env:DEVELOPMENT_CLINICIAN_ID = 'clinician-test'
corepack pnpm --filter @ai-clinic/integration run dev
```

Verify both endpoints before opening Doctor Web:

```powershell
Invoke-WebRequest http://127.0.0.1:3001/health/live
Invoke-WebRequest http://127.0.0.0.1:3001/health/ready
```

2## 4.4 Doctor Web

In a second dedicated terminal:

```powershell
corepack pnpm --filter @ai-clinic/doctor-web run dev
```

Open `http://localhost:5173` in a new browser context. No browser login is expected.

### 4.5 Browser demo

1. Start from Patient Search and search `patient-test`.
2. Perform the explicit human confirmation.
3. Open or create the Direct Encounter and remain on `encounter-test`.
4. Enter Doctor Workspace.
5. Save a Manual Note Draft.
6. Save a Diagnosis Draft.
7. Save a Prescription Draft.
8. Refresh the browser page.
9. Verify the same tenant, clinic, patient, and Encounter remain in scope and all three drafts restore without cross-module overwrite.

The browser must continue to show draft-only behavior. Formal Note Signing, Formal Diagnosis Confirmation, and Formal Prescription Signing remain blocked; unsupported prescription safety remains not available. Stop immediately if a formal state appears signed, confirmed, or safe.

### 4.6 Controlled database-unavailable and recovery check

With the browser and Integration running, use only the current run's Compose project:

```powershell
docker compose --project-name ai-clinic-demo-run1 --env-file .demo-run.env -f infra/docker/compose.dev.yml stop postgres
# Trigger one safe read or draft operation and record only the stable error code,
# correlation ID, and redacted diagnostic location. Do not record patient payloads.
docker compose --project-name ai-clinic-demo-run1 --env-file .demo-run.env -f infra/docker/compose.dev.yml start postgres
Invoke-WebRequest http://127.0.0.1:3001/health/ready
```

Verify recovery without manual database writes. If the error is not a stable, redacted error with a correlation ID, or readiness does not return, stop and report a blocker.

## 5. Run 1 controlled stop

Stop only the services started for Run 1; retain all Run 1 volumes and logs for evidence:

```powershell
docker compose --project-name ai-clinic-demo-run1 --env-file .demo-run.env -f infra/docker/compose.dev.yml down
```

Stop the two application terminals. Close the Run 1 browser context. Do not delete the Compose project volumes.

## 6. Run 2 — independent repeatability run

Repeat Sections 4 and 5 using **only:** the project name `ai-clinic-demo-run2`. This must create a new PostgreSQL volume and use a new browser context. Do not rely on Run 1 processes, browser state, ports, database state, or manual operations.

The second run passes only when the complete Patient Search → human confirmation → Encounter → Doctor Workspace → Note/Diagnosis/Prescription drafts → refresh → three-draft restoration flow succeeds again, with the safety boundary unchanged.

## 7. Stop conditions and evidence

Stop and report instead of modifying source if any of the following occurs: baseline mismatch; non-clean worktree before the Runbook commit; stale Compose project/volume; port ownership conflict; migration failure; failed live/readiness endpoint; synthetic scope mismatch; browser login requirement; missing draft restoration; cross-module overwrite; missing correlation ID/redaction; or any formal clinical state transition.

Collect only redacted operational evidence: command outcome, health/readiness status, migration identifiers, stable error code, correlation ID, and browser assertions. Do not collect secrets, real patient data, raw clinical text, or unredacted request/response payloads.

## 8. Final decision

`DEMO_GO` requires two independently fresh-volume runs, both complete browser flows, refresh restoration, recovery proof, unchanged safety boundaries, and a credible final Git state. `DEMO_GO` never changes `PRODUCTION_MEDICAL_GO_LIVE: BLOCKED`.
