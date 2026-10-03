const fs = require("fs"),
  cp = require("child_process"),
  path = require("path");
const cwd = "C:/Temp/aci0283-r2-20260927/snapshot";
const commands = [
  "corepack pnpm --config.verifyDepsBeforeRun=false test:platform-admin-custody",
  "corepack pnpm --config.verifyDepsBeforeRun=false --filter @ai-clinic/integration test src/routes/platform-admin.test.ts src/routes/staff-identity.test.ts src/adapters/construction/identity-domain-principal-resolver.test.ts src/adapters/oidc/oidc-verified-identity-resolver.test.ts src/domain/scribe-runtime-policy.test.ts src/domain/identity-domain.test.ts src/domain/staff-identity-lifecycle.test.ts src/domain/platform-clinic-lifecycle.test.ts src/adapters/construction/production-principal-resolver-construction.test.ts src/adapters/construction/staff-identity-policy-principal-resolver.test.ts",
  "corepack pnpm --config.verifyDepsBeforeRun=false --filter @ai-clinic/integration typecheck",
  "corepack pnpm --config.verifyDepsBeforeRun=false exec eslint infra/operations/pre-pilot-gates/verify-platform-admin-custody-e2e.mjs",
  "corepack pnpm --config.verifyDepsBeforeRun=false exec prettier --check package.json infra/docker/production/staff-identity-plan.md infra/operations/pre-pilot-gates/verify-platform-admin-custody-e2e.mjs .agents/work-items/ACI-0283.json .agents/work-items/agent-outputs/ACI-0283.json .agents/work-items/task-requests/ACI-0283.json",
  "node .agents/scripts/check-work-items.mjs",
  "node .agents/scripts/check-governance.mjs",
  "node .agents/scripts/check-handoffs.mjs",
  "node .agents/scripts/check-sensitive-logs.mjs",
  "node C:/Temp/aci0283-r2-20260927/integrity.cjs",
  "node C:/Temp/aci0283-r2-20260927/suite-probes.mjs",
];
const results = commands.map((command) => {
  const start = Date.now();
  const r = cp.spawnSync(
    "powershell.exe",
    ["-NoProfile", "-Command", command],
    { cwd, encoding: "utf8" },
  );
  const result = {
    command,
    cwd,
    exitCode: r.status,
    durationMs: Date.now() - start,
    stdout: r.stdout,
    stderr: r.stderr,
  };
  console.log(
    JSON.stringify({
      command,
      exitCode: r.status,
      durationMs: result.durationMs,
      output: r.stdout.slice(-500),
    }),
  );
  return result;
});
fs.writeFileSync(
  "C:/Temp/aci0283-r2-20260927/check-results.json",
  JSON.stringify(results, null, 2) + "\n",
);
