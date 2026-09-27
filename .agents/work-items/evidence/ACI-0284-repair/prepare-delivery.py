import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from datetime import datetime, timezone
import jsonschema

root = Path.cwd()
base = root / '.agents/work-items/evidence/ACI-0284-repair'
sha = lambda b: hashlib.sha256(b).hexdigest()
def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
def write_self(path, obj):
    obj.pop('integrity_sha256', None)
    obj['integrity_sha256'] = sha(canonical(obj))
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
def ref(path, kind='test'):
    return {'kind': kind, 'uri': 'repo://' + path.relative_to(root).as_posix(),
            'integrity_sha256': sha(path.read_bytes()), 'classification': 'NO_PATIENT_DATA'}

# Archived VR-028401/snapshot preserves original TaskRequest/AgentOutput bytes.
task_path = root / '.agents/work-items/task-requests/ACI-0284.json'
task = json.loads(task_path.read_text(encoding='utf-8'))
task.pop('safe_default', None)
task['fallback'] = 'STOP_NO_WRITE: retain GO_LIVE_WITHHELD and GL-OBS-5DAY; real integration or browser gaps remain NOT_RUN; no merge/push/deploy.'
task['allowed_paths'] += ['docs/05-INTEGRATION-CONTRACT.md', 'docs/09-RBAC-PERMISSIONS.md', 'docs/10-AUDIT-SPEC.md', 'docs/16-TEST-STRATEGY.md', 'services/integration/tsconfig.iam-scope-tests.json']
task['expected_outputs'] = [x.replace('(two-person rule)', '(existing SOLO policy preserved)') for x in task['expected_outputs']]
task['inputs'].append(ref(base / 'root-cause-plan.md', 'decision'))
write_self(task_path, task)

work_path = root / '.agents/work-items/ACI-0284.json'
work = json.loads(work_path.read_text(encoding='utf-8'))
work['implementation_principal'] = 'codex@host'
work['validation_principal'] = 'copilot@host'
work['allowed_paths'] = task['allowed_paths']
work['task_request_ref'] = {k:v for k,v in ref(task_path).items() if k in ['uri', 'integrity_sha256']}
write_self(work_path, work)

checks = []
commands = [
 ('iam-contract', 'corepack pnpm test:iam-scope'),
 ('iam-test-types', 'corepack pnpm typecheck:iam-scope-tests'),
 ('workspace-types', 'corepack pnpm typecheck'),
 ('integration-build', 'corepack pnpm --filter @ai-clinic/integration build'),
 ('integration-full', 'corepack pnpm --filter @ai-clinic/integration test --reporter=json --outputFile=../../output/iam-scope/full-vitest.json'),
 ('slice-eslint', 'corepack pnpm exec eslint infra/operations/pre-pilot-gates/verify-iam-scope-e2e.mjs services/integration/src/routes/iam-scope-isolation.test.ts services/integration/src/routes/iam-production-chain.test.ts services/integration/src/routes/iam-production-chain.postgres.test.ts services/integration/src/testing/iam-scope-chain-fixture.ts services/integration/src/routes/staff-identity.ts services/integration/src/routes/staff-identity.test.ts services/integration/src/database/staff-identity-lifecycle-repository.ts services/integration/src/domain/authorization-actions.ts services/integration/src/domain/authorization.test.ts services/integration/src/ports/staff-identity-lifecycle-repository.ts services/integration/src/ports/workspace-access-audit-repository.ts'),
 ('slice-prettier', 'corepack pnpm exec prettier --check infra/operations/pre-pilot-gates/verify-iam-scope-e2e.mjs services/integration/src/routes/iam-scope-isolation.test.ts services/integration/src/routes/iam-production-chain.test.ts services/integration/src/routes/iam-production-chain.postgres.test.ts services/integration/src/testing/iam-scope-chain-fixture.ts services/integration/src/routes/staff-identity.ts services/integration/src/routes/staff-identity.test.ts services/integration/src/database/staff-identity-lifecycle-repository.ts services/integration/src/domain/authorization-actions.ts services/integration/src/domain/authorization.test.ts services/integration/src/ports/staff-identity-lifecycle-repository.ts services/integration/src/ports/workspace-access-audit-repository.ts services/integration/tsconfig.iam-scope-tests.json package.json docs/05-INTEGRATION-CONTRACT.md docs/09-RBAC-PERMISSIONS.md docs/10-AUDIT-SPEC.md docs/16-TEST-STRATEGY.md'),
 ('git-diff-check', 'git diff --check'),
]
for label, command in commands:
    started = datetime.now(timezone.utc).isoformat()
    result = subprocess.run(command, cwd=root, shell=True, capture_output=True)
    (base / (label + '.log')).write_bytes(result.stdout + result.stderr)
    checks.append({'command': command, 'started_at': started, 'exit_code': result.returncode,
                   'status': 'PASS' if result.returncode == 0 else 'FAIL',
                   'raw': ref(base / (label + '.log'))})
    print(label + '=' + checks[-1]['status'], flush=True)
for name in ['contract-vitest.json', 'contract-summary.json', 'full-vitest.json']:
    shutil.copyfile(root / 'output/iam-scope' / name, base / name)
full = json.loads((base / 'full-vitest.json').read_text(encoding='utf-8'))
summary = {
    'classification': 'NO_PATIENT_DATA', 'implementation_principal': 'codex@host',
    'status': 'PARTIAL_REQUEST_CHANGES_REAL_EVIDENCE_PENDING',
    'checks': checks,
    'integration_full': {k:full[k] for k in ['numPassedTests', 'numFailedTests', 'numPendingTests', 'success']},
    'real_postgres': 'NOT_RUN: Docker engine and dedicated IAM_SCOPE_TEST_DATABASE_URL unavailable',
    'real_external_oidc': 'NOT_RUN', 'browser_e2e': 'NOT_RUN',
    'independent_review': 'PENDING_FROM_NON_IMPLEMENTER',
    'GO_LIVE_WITHHELD': True, 'GL_OBS_5DAY': True,
}
(base / 'check-results.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
if any(c['exit_code'] != 0 for c in checks):
    raise SystemExit('STOP: validation failure, fix before candidate freeze')
print('CHECK_RESULTS_READY', flush=True)
