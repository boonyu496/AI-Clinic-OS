# ACI-0118 R2 inherited GitHub CI failure

- Reviewer: `cursor.cloud.independent-reviewer`
- Branch: `cursor/aci-0118-candidate-review-721f` @ `e3f44ddbd1145b0cc921eb0ca49ba6837dead2f2`
- Check: GitHub Actions `agent-governance` / `pnpm verify`
- Run: `34074152935` (PR #2)
- Result: **FAIL** at `corepack pnpm audit --prod --audit-level=high`

## What passed before the audit

`validate:agent-governance`, `validate:work-items`, and `validate:handoffs` all PASS on this commit. The job never reached format/lint/typecheck/test/build.

## Root cause (inherited, not introduced by this review)

`fast-uri` via `fastify@5.11.3` in `@ai-clinic/integration`:

- Installed: `fast-uri@3.1.5` and `fast-uri@4.1.2`
- Advisories: GHSA-5jgf-p345-68v8, GHSA-f65p-4m7j-42xc, GHSA-fph4-wmhf-6fwf, GHSA-jqff-g426-hqxp
- Audit output: 10 vulnerabilities (2 moderate, 8 high); command EXIT 1

The same `pnpm audit` failure stopped PR #1 (`34043925846`, 2026-09-06). This review did not add Fastify, `fast-uri`, or lockfile edits.

`.github/workflows/agent-governance.yml` runs `pnpm verify` on pull requests. `delivery/dlv00-clean-baseline` is not in that workflow’s push list, so the delivery SHA `65f707a` was not itself gated by this job.

## Why this review does not patch it

ACI-0118 reviewer allowed paths are `.agents/work-items/**`, `AI-HANDOFF.md`, and `AI-ONDUTY.md`. Pinning `fast-uri` would be an unrelated dependency-tree change. AGENTS.md forbids mixing that into this registration, and Dual-AI forbids the reviewer from becoming the implementer of a product/lockfile fix.

## Follow-up (separate work item)

Owner/implementer: patch `fast-uri` to `>=3.1.6` and `>=4.1.3` (or a Fastify release that already carries those pins), re-run `pnpm audit --prod --audit-level=high`, and keep the change off this review PR.
