# ACI-0154 staff-login browser E2E

Synthetic-only. This directory holds the environment bootstrap, identity seed,
and regression runner for Doctor Web staff login plus doctor workspace mount.

Do not use in shared, preview, or production environments. Secrets stay in the
untracked `.env.integration-lab`. This suite is not `E2E-VERIFIED` or
`PRODUCTION-READY`.

## Unconfigured (always)

```powershell
corepack pnpm test:e2e:staff-login
```

Starts Doctor Web without OIDC and asserts the login shell stays closed.

## Live synthetic lab

```powershell
node testing/e2e/staff-login/run-regression.mjs --live
```

The runner prepares loopback TLS, starts Dex/Caddy and Integration Postgres,
migrates, seeds the synthetic doctor from the real Dex `sub`, starts Integration
with `IAM_RUNTIME_MODE=production_verified`, then Playwright logs in through the
browser and asserts the doctor workspace mounts.
