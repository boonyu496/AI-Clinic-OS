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

Run the G1-05-C combined drill, which executes an isolated PostgreSQL backup
and restore, an isolated migration transaction and checksum lab, and a Docker
image save/preflight/load lab:

```powershell
node infra/operations/recovery-lab/verify-migration-backup-drill.mjs
```

`--self-test` runs only local policy and corruption checks; it does not
measure recovery objectives. The combined command exits nonzero if Docker,
any database or image probe, cleanup, or the measured objectives fail. The
image manifest uses an ephemeral Ed25519 key generated inside the lab, so it
proves the signature check but does not establish a production release trust
root. The command only removes its own unique Docker project resources and
synthetic image tag.

The command prints a secret-free JSON result. A reviewer may store that result
under `infra/evidence/` after confirming cleanup. Do not redirect Docker error
output or environment dumps into repository evidence.

Passing this lab does not cover Medplum, ERPNext/Marley, object storage,
off-site copies, a production KMS, live certificate renewal, production network
controls, or authorized reconciliation before writes resume. Those remain
release gates.
