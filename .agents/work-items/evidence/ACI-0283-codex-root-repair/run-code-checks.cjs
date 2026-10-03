const fs=require('fs'),cp=require('child_process');
const cwd='C:/Users/陈雨/.codex/worktrees/aci0283-r3-review/Clinic Management System';
const commands=[
'corepack pnpm --config.verifyDepsBeforeRun=false test:platform-admin-custody',
'corepack pnpm --config.verifyDepsBeforeRun=false --filter @ai-clinic/integration test src/routes/platform-admin.test.ts src/routes/staff-identity.test.ts src/adapters/construction/identity-domain-principal-resolver.test.ts src/adapters/oidc/oidc-verified-identity-resolver.test.ts src/adapters/oidc/platform-admin-bootstrap-proof.test.ts src/domain/scribe-runtime-policy.test.ts src/domain/identity-domain.test.ts src/domain/staff-identity-lifecycle.test.ts src/domain/platform-clinic-lifecycle.test.ts src/adapters/construction/production-principal-resolver-construction.test.ts src/adapters/construction/staff-identity-policy-principal-resolver.test.ts',
'corepack pnpm --config.verifyDepsBeforeRun=false --filter @ai-clinic/integration typecheck',
'corepack pnpm --config.verifyDepsBeforeRun=false --filter @ai-clinic/integration build',
'corepack pnpm --config.verifyDepsBeforeRun=false exec eslint infra/operations/pre-pilot-gates/verify-platform-admin-custody-e2e.mjs services/integration/src/adapters/oidc/platform-admin-bootstrap-proof.ts services/integration/src/adapters/oidc/platform-admin-bootstrap-proof.test.ts',
'corepack pnpm --config.verifyDepsBeforeRun=false exec prettier --check infra/docker/production/staff-identity-plan.md infra/operations/pre-pilot-gates/verify-platform-admin-custody-e2e.mjs services/integration/src/adapters/oidc/platform-admin-bootstrap-proof.ts services/integration/src/adapters/oidc/platform-admin-bootstrap-proof.test.ts AGENTS.md docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md',
'wsl -d Ubuntu-24.04 -- bash -n "/mnt/c/Users/陈雨/.codex/worktrees/aci0283-r3-review/Clinic Management System/infra/docker/production/provision-platform-admin.sh"',
'git diff --check'];
const results=commands.map(command=>{const start=Date.now();const r=cp.spawnSync('powershell.exe',['-NoProfile','-Command',command],{cwd,encoding:'utf8'});const result={command,exitCode:r.status,durationMs:Date.now()-start,stdout:r.stdout,stderr:r.stderr};console.log(JSON.stringify({command,exitCode:r.status,durationMs:result.durationMs,output:r.stdout.slice(-300)}));return result;});
fs.writeFileSync('C:/Temp/aci0283-repair-20260927/code-check-results.json',JSON.stringify(results,null,2)+'\n');process.exitCode=results.some(x=>x.exitCode!==0)?1:0;
