# ACI-0121 self-validation

- Worktree: `C:/Temp/aci0121-drug-dose-model`
- Branch: `cursor/aci-0121-drug-dose-model`
- Baseline: `3cb9c7debe8f3bbefc90248f6328fb4f5a55565f`
- Date: 2026-09-07

Commands run in this tree:

- `corepack pnpm typecheck` PASS
- `corepack pnpm lint` PASS
- `corepack pnpm format:check` PASS
- `corepack pnpm test` PASS (integration 392 passed / 2 skipped; doctor-web 22 passed)
- `corepack pnpm build` PASS
- `node .agents/scripts/check-governance.mjs` PASS
- `node .agents/scripts/check-work-items.mjs` PASS
- `node .agents/scripts/check-handoffs.mjs` PASS

Not run: live PostgreSQL migration apply, browser E2E, ERP, production deploy.
