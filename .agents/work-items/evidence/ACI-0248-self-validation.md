# ACI-0248 实施者自测

- Work item: ACI-0248
- Principal: cursor@host
- Time: 2026-09-20 00:45 +08:00
- Claim: IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION
- Evidence grade: TESTED (local catalog and fail-closed assertions only)
- Not claimed: INTEGRATION-VERIFIED, E2E-VERIFIED, PRODUCTION-READY, T-06 complete, live rebuild, DNS change

## Commands

```text
corepack pnpm --filter @ai-clinic/integration run test:production-platform
corepack pnpm --filter @ai-clinic/integration run typecheck
corepack pnpm validate:deployment-security
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/production-dex-template.test.ts
```

Governance checks will be recorded after work-item/handoff files are written.

## Results

- `test:production-platform`: 2 files / 16 passed (existing T-06 pin plus D-02-B dual-host catalog, dirty-promotion reject, swap/tunnel/identity gates, and BOM file assertions).
- Integration `typecheck`: PASS (`tsc --noEmit`).
- `validate:deployment-security`: PASS, including recursive Compose loopback scan of `infra/docker/production/`.
- Production Dex template test: 1 passed (Chengdu T-01 example unchanged).
- `node .agents/scripts/check-work-items.mjs`: CONSTRUCTION_WORK_ITEMS=PASS
- `node .agents/scripts/check-handoffs.mjs`: HANDOFF_CONTINUITY=PASS (tasks=121)
- `node .agents/scripts/check-governance.mjs`: AGENT_GOVERNANCE_CONSTRUCTION=PASS
- `node .agents/scripts/check-sensitive-logs.mjs`: SENSITIVE_LOG_SCAN=PASS

## Not run (reason)

- No SSH to `82.156.85.60` or `154.8.237.187`.
- No Debian 12 console reinstall.
- No `git commit`, `git push`, deploy, or DNS change.
- Root `pnpm verify` / full Integration suite not re-run; this slice did not change product behavior. Shared dirty tree contains unrelated prior files.

## Fail-closed facts checked

- Dirty preview promotion without clean reinstall is rejected.
- Clinical and operations Compose stay split; ERP is not on the clinical host.
- Ad-hoc SSH tunnels and public ERP ports are rejected.
- Dex plan has no `staticPasswords:` key and no filled secret values.
- Live Beijing writers remain `UNAVAILABLE_PRODUCTION_ASSEMBLY`.
