# Synthetic recovery drill

This lab proves the mechanics of a protected PostgreSQL backup, isolated
restore, integrity check, and measured RPO/RTO without patient data or a
production platform. It creates two ephemeral PostgreSQL containers on an
internal Docker network, writes three synthetic references, encrypts the dump
with an in-memory AES-256-GCM key, restores it, compares deterministic hashes,
then removes the containers, volumes, key, and backup artifact.

Run the no-Docker negative and crypto checks:

```powershell
corepack pnpm test:recovery-drill
```

Run the actual isolated drill only on an approved workstation with Docker
running:

```powershell
node infra/operations/recovery-lab/run-recovery-drill.mjs
```

The command prints a secret-free JSON result. A reviewer may store that result
under `infra/evidence/` after confirming cleanup. Do not redirect Docker error
output or environment dumps into repository evidence.

Passing this lab does not cover Medplum, ERPNext/Marley, object storage,
off-site copies, a production KMS, live certificate renewal, production network
controls, or authorized reconciliation before writes resume. Those remain
release gates. Test-phase synthetic offsite packing is a separate tool under
`infra/operations/offsite-backup-r2/` and still does not authorize PHI in R2.
