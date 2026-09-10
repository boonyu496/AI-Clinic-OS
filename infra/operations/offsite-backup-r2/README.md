# Test-only encrypted offsite backup (ACI-0160)

This tool packs a **synthetic** preview manifest, encrypts it with AES-256-GCM
(same envelope as the ACI-0134 recovery lab), and can PUT the ciphertext to
Cloudflare R2. It is **not** a production backup, not a MySQL dump, and not
authorization to store PHI.

## Classification fail-closed

The payload must be `SYNTHETIC_TEST_ONLY` from the ACI-0160 lab source. FHIR
clinical resources, identity-number fields, `PGDMP` / mysqldump / SQLite
signatures, and production classifications are refused.

Do not point this tool at `/www/wwwroot`, host MySQL, Medplum, or ERPNext.
Do not upload real clinic backups to R2.

## Commands

No-network crypto and guard self-test:

```powershell
corepack pnpm test:offsite-backup
```

Pack locally (still synthetic only; prints secret-free JSON):

```powershell
node infra/operations/offsite-backup-r2/run-offsite-backup.mjs
```

Upload only after the owner creates an R2 bucket and API token **out of band**.
Copy `.env.example` keys into an untracked file such as `.env.aci0160-r2-backup`
(gitignored). Never commit the key, token, or account id.

```powershell
node infra/operations/offsite-backup-r2/run-offsite-backup.mjs --upload
```

Missing credentials skip the upload (`UPLOAD_SKIPPED_NO_CREDENTIALS`, exit 2
with `--upload`). That skip is not an offsite copy.

## Evidence ceiling

Passing the self-test is laboratory `TESTED`. It does not prove restore from
R2, mainland residency, production KMS, or close D-02 for go-live. Go-live
backups must use Tencent COS in a different mainland region, with the
encryption key held outside the server and outside git.
