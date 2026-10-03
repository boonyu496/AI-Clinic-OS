const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const dir = __dirname;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const commands = [
  ['model', 'node infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs --self-test'],
  ['model-unit', 'node --test infra/operations/pre-pilot-gates/verify-clin-core-e2e.test.mjs'],
  ['production-target', 'corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/clin-core-chain.test.ts src/routes/patients.test.ts src/routes/encounters.test.ts src/adapters/medplum/medplum-clinical-gateway.test.ts src/database/patient-confirmation-gate.test.ts src/database/patient-confirmation-audit-repository.test.ts src/domain/authorization.test.ts src/testing/clin-core-postgres.test.ts --maxWorkers=2 --reporter=json --outputFile=../../.agents/work-items/evidence/ACI-0285-VR-028503/production-target.json'],
  ['frontend-target', 'corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/api/encounter-start-recovery.test.ts src/workspace/EncounterStartRecovery.test.tsx --maxWorkers=2 --reporter=json --outputFile=../../.agents/work-items/evidence/ACI-0285-VR-028503/frontend-target.json'],
  ['types', 'corepack pnpm typecheck'],
  ['clin-types', 'corepack pnpm --filter @ai-clinic/integration exec tsc -p tsconfig.clin-core-tests.json --noEmit'],
  ['governance', 'corepack pnpm validate:agent-governance'],
  ['work-items', 'corepack pnpm validate:work-items'],
  ['handoffs', 'corepack pnpm validate:handoffs'],
  ['sensitive', 'corepack pnpm scan:sensitive-logs'],
  ['format', 'corepack pnpm exec prettier --check .agents/work-items/ACI-0285.json .agents/work-items/agent-outputs/ACI-0285.json .agents/work-items/human-gates/ACI-0285-owner-encounter-registration-policy-ruling.json'],
];
const results = [];
for (const [name, command] of commands) {
  const start = Date.now();
  const r = cp.spawnSync('powershell.exe', ['-NoProfile', '-Command', command], {encoding:'utf8', maxBuffer:30*1024*1024, env:{...process.env, CI:'1', NO_COLOR:'1'}});
  const output = (r.stdout || '') + (r.stderr || '');
  const file = path.join(dir, name + '.txt');
  fs.writeFileSync(file, output);
  results.push({name, command, exit_code:r.status, elapsed_ms:Date.now()-start, evidence:path.relative(process.cwd(),file).replaceAll('\\','/'), sha256:sha(fs.readFileSync(file)), error:r.error?.message});
  fs.writeFileSync(path.join(dir,'checks.json'),JSON.stringify(results,null,2)+'\n');
  console.log(name+': exit='+r.status+' elapsed='+Math.round((Date.now()-start)/1000)+'s');
}
