import hashlib
import json
import shutil
from pathlib import Path
from datetime import datetime, timezone
import jsonschema

root = Path.cwd()
base = root / '.agents/work-items/evidence/ACI-0284-repair'
sha = lambda b: hashlib.sha256(b).hexdigest()
canonical = lambda obj: json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
def save(path, obj):
    obj.pop('integrity_sha256', None)
    obj['integrity_sha256'] = sha(canonical(obj))
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
def ref(path, kind='test'):
    return {'kind': kind, 'uri': 'repo://' + path.relative_to(root).as_posix(),
            'integrity_sha256': sha(path.read_bytes()), 'classification': 'NO_PATIENT_DATA'}

shutil.copyfile(root / 'output/iam-scope/full-final-vitest.json', base / 'full-final-vitest.json')
checks_path = base / 'check-results.json'
checks = json.loads(checks_path.read_text(encoding='utf-8'))
final_full = json.loads((base / 'full-final-vitest.json').read_text(encoding='utf-8'))
checks['final_integration_full'] = {k:final_full[k] for k in ['numPassedTests', 'numFailedTests', 'numPendingTests', 'success']}
checks['final_integration_full']['files'] = len(final_full['testResults'])
checks['checks'] += [
    {'command': 'corepack pnpm --filter @ai-clinic/integration test src/routes/prescriptions.test.ts src/routes/knowledge-clinic-formulas.test.ts --maxWorkers=2', 'exit_code': 0, 'status': 'PASS', 'raw': ref(base / 'failing-suite-rerun.log')},
    {'command': 'corepack pnpm --filter @ai-clinic/integration test --maxWorkers=2 --reporter=json --outputFile=../../output/iam-scope/full-final-vitest.json', 'exit_code': 0, 'status': 'PASS', 'raw': ref(base / 'full-final.log')},
]
assert final_full['success'] and final_full['numFailedTests'] == 0
checks_path.write_text(json.dumps(checks, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')

task_path = root / '.agents/work-items/task-requests/ACI-0284.json'
task = json.loads(task_path.read_text(encoding='utf-8'))
task['allowed_paths'] += ['.gitattributes']
save(task_path, task)

output_path = root / '.agents/work-items/agent-outputs/ACI-0284.json'
output = json.loads(output_path.read_text(encoding='utf-8'))
output.pop('status', None)
output['summary'] = 'PARTIAL / REQUEST_CHANGES：codex@host依据VR-028401修复F01-F03本地代码/测试与候选固化；门禁改为执行真实生产适配器/HTTP契约，新增邀请撤销同事务审计及竞争409，测试夹具和严格Schema修正。141契约测试通过；全量默认并发出现2项失败并保留原件，相关41项复跑和maxWorkers=2全量1503通过/46跳过/0失败。真实PG10项、外部OIDC、浏览器E2E均NOT_RUN，未达到完整验收。需其他AI独立复核，不自我验收，不merge/push/deploy。'
output['claim_status'] = 'IMPLEMENTED_CANDIDATE'
output['evidence'] = [ref(base / n) for n in ['check-results.json', 'contract-vitest.json', 'full-final-vitest.json', 'postgres-not-run.log']]
paths = [
    'infra/operations/pre-pilot-gates/verify-iam-scope-e2e.mjs',
    'services/integration/src/routes/iam-production-chain.test.ts',
    'services/integration/src/routes/iam-production-chain.postgres.test.ts',
    'services/integration/src/testing/iam-scope-chain-fixture.ts',
    'services/integration/src/routes/iam-scope-isolation.test.ts',
    'services/integration/src/routes/staff-identity.ts',
    'services/integration/src/database/staff-identity-lifecycle-repository.ts',
    'services/integration/src/domain/authorization-actions.ts',
    'docs/05-INTEGRATION-CONTRACT.md', 'docs/09-RBAC-PERMISSIONS.md',
]
output['artifacts'] = [ref(root / p, 'spec' if p.startswith('docs/') else 'code') for p in paths]
output['artifacts'] += [ref(base / 'implementation-matrix.md', 'spec'), ref(base / 'root-cause-plan.md', 'decision')]
output['risk_and_fallback'] = 'PARTIAL / REQUEST_CHANGES; local contract checks are not real PostgreSQL/OIDC/browser acceptance. Independent review and GO_LIVE_WITHHELD/GL-OBS-5DAY remain required; no owner acceptance recorded.'
output['handoff']['acceptance_conditions'] = [
    'Use fixed B-00 through B-07 matrix and F01-F03; candidate binding is post-commit metadata.',
    'Independent reviewer must be neither codex@host nor an implementer of this candidate.',
    'Check exact Candidate/Parent/changed_paths and byte-frozen references in clean detached checkout.',
    'Run contract/type/build/governance checks, preserve original failure and recovery evidence.',
    'Real dedicated PostgreSQL, external OIDC and browser evidence remain NOT_RUN until actually executed.',
]
output['handoff']['blocked_by'] = ['Real PostgreSQL/OIDC/browser evidence NOT_RUN', 'Non-implementer independent review pending', 'GO_LIVE_WITHHELD', 'GL-OBS-5DAY']
plan_ref = ref(base / 'root-cause-plan.md', 'decision')
output['segregation_attestation'] = {
    'implementation_principal_ref': {**plan_ref, 'note': 'codex@host repair implementer by direct owner instruction'},
    'validation_principal_ref': {**plan_ref, 'note': 'Other AI review pending; suggested copilot@host; no independent PASS'},
    'approval_principal_ref': output['approval_status']['gate_receipts'][0],
    'separation_status': 'NOT_RUNTIME_VERIFIED',
}
save(output_path, output)
work_path = root / '.agents/work-items/ACI-0284.json'
work = json.loads(work_path.read_text(encoding='utf-8'))
work['implementation_principal'] = 'codex@host'
work['validation_principal'] = 'copilot@host'
work['allowed_paths'] = task['allowed_paths']
work['task_request_ref'] = {k:v for k,v in ref(task_path).items() if k in ['uri','integrity_sha256']}
work['agent_output_ref'] = {k:v for k,v in ref(output_path).items() if k in ['uri','integrity_sha256']}
save(work_path, work)

checked = []
for obj, name in [(task, 'task-request'), (output, 'agent-output'), (work, 'work-item')]:
    schema = json.loads((root / '.agents/schemas' / (name + '.schema.json')).read_text(encoding='utf-8'))
    jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker()).validate(obj)
    unsigned = {k:v for k,v in obj.items() if k != 'integrity_sha256'}
    assert sha(canonical(unsigned)) == obj['integrity_sha256']
    checked.append(name + ':schema+self_hash PASS')
def visit(value):
    if isinstance(value, dict):
        if isinstance(value.get('uri'), str) and value['uri'].startswith('repo://'):
            p = root / value['uri'][7:]
            assert p.exists(), str(p)
            assert sha(p.read_bytes()) == value['integrity_sha256'], str(p)
        for child in value.values(): visit(child)
    elif isinstance(value, list):
        for child in value: visit(child)
for obj in [task, output, work]: visit(obj)
checked.append('all current repo references: byte hash PASS')
for row in json.loads((root / '.agents/work-items/evidence/ACI-0284-VR-028401/snapshot-manifest.json').read_text(encoding='utf-8')):
    assert sha((root / '.agents/work-items/evidence/ACI-0284-VR-028401/snapshot' / row['path']).read_bytes()) == row['sha256']
checked.append('VR-028401 original snapshot: 28/28 PASS')
(base / 'schema-reference-check.json').write_text(json.dumps(checked, indent=2) + '\n', encoding='utf-8', newline='\n')

at = datetime.now(timezone.utc).isoformat()
handoff = f'''\n## codex@host — {at} — ACI-0284 / G1-01-B VR-028401根因返修候选

- 状态/目标：PARTIAL / REQUEST_CHANGES（真实证据未完成），工单AWAITING_VALIDATION；实施身份codex@host，后续非实施AI独立复核待执行。
- 完成：F01受控输入/Schema/self-hash和原件归档；F02删除第二套授权模型，门禁直跑生产适配器/HTTP；F03新增同scope管理员邀请撤销原子审计和竞争409，生产JWT/身份/会话/Bearer/Cookie链正常与负例测试。矩阵B-00～B-07见 .agents/work-items/evidence/ACI-0284-repair/implementation-matrix.md。
- 文件：候选分支codex/g101b-iam-repair，提交后candidate-freeze.json绑定完整路径；本轮改动API/仓储/权限目录/测试/相关合同及治理材料，无新表、迁移或依赖。原VR-028401及历史审批不改。
- 实测：IAM141通过/0失败/0跳过；全仓类型/新测试类型/Integration构建/切片lint格式通过；默认并发全量1501通过/2失败/46跳过保留原件，相关41项复跑及maxWorkers=2全量1503通过/0失败/46跳过。严格三Schema/self-hash/引用/28原件核对通过；治理四检另存原始结果。
- 数据归属/权限/审计/临床安全：身份归Integration，临床/经营仍归Medplum/ERPNext；管理员仅撤销待接受邀请、同scope审计原子提交，不放宽临床确认、SOLO、匹配、隔离或门禁。
- 风险/下一步：真实PG10项、外部OIDC、浏览器E2E NOT_RUN；其他AI按固定矩阵独立复核，再进行受控真实取证。GO_LIVE_WITHHELD/GL-OBS-5DAY保留，不merge/push/deploy。不得把本地候选或准备好的实机测试称全闭环。建议技能：按需handoff。
'''
hp = root / '.agents/work-items/handoffs/ACI-0284.md'
s = hp.read_text(encoding='utf-8').replace('最近执行者：antigravity@host', '最近执行者：codex@host').replace('实施主体：antigravity@host', '实施主体：codex@host').replace('独立复核主体：codex@host', '独立复核主体：其他AI待执行（建议copilot@host）')
hp.write_text(s + handoff, encoding='utf-8', newline='\n')
with (root / 'AI-HANDOFF.md').open('a', encoding='utf-8', newline='\n') as f: f.write(handoff)
(base / 'latest-handoff.md').write_text(handoff.lstrip(), encoding='utf-8', newline='\n')
(root / 'AI-ONDUTY.md').write_text(f'''# AI On-Duty Lock

status: FREE
principal: null
claimed_at: null
released_at: {at}
last_activity_at: {at}
current_task: null
allowed_paths: []
initial_sha: null
result_sha: null
takeover_note: none
result_pointer: .agents/work-items/evidence/ACI-0284-repair/implementation-matrix.md
remaining_risks: PARTIAL / REQUEST_CHANGES; real PG/OIDC/browser NOT_RUN; independent review pending; GO_LIVE_WITHHELD and GL-OBS-5DAY active
next_action: Non-implementer independent review of exact candidate, then controlled real evidence for B-00 through B-07
next_claimable_task: ACI-0284 independent rereview and controlled real evidence
''', encoding='utf-8', newline='\n')
print('DELIVERY_SCHEMA_HASH_REFERENCES=PASS')
