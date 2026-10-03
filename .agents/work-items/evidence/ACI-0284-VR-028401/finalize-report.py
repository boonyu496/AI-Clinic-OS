import json
import hashlib
from pathlib import Path
from datetime import datetime, timezone
import jsonschema

root = Path.cwd()
base = root / '.agents/work-items/evidence/ACI-0284-VR-028401'
report_path = root / '.agents/work-items/validation-reports/ACI-0284-VR-028401.json'
md = root / '.agents/work-items/validation-reports/ACI-0284-VR-028401.md'
manifest = json.loads((base / 'snapshot-manifest.json').read_text(encoding='utf-8'))
results = json.loads((base / 'preflight-results.json').read_text(encoding='utf-8'))
sha = lambda b: hashlib.sha256(b).hexdigest()
ref = lambda p: {'uri': 'repo://' + p.relative_to(root).as_posix(), 'integrity_sha256': sha(p.read_bytes())}
evidence = [ref(md), ref(base / 'snapshot-manifest.json'), ref(base / 'preflight-results.json')]
commands = [{'command': 'reviewer: exact Candidate/Parent/changed_paths and isolated checkout', 'status': 'FAIL', 'evidence_ref': evidence[2]},
 {'command': 'reviewer: byte-frozen reference hashes (8/8)', 'status': 'PASS', 'evidence_ref': evidence[2]},
 {'command': 'reviewer: frozen self-test model (46/46; simulation only)', 'status': 'PASS', 'evidence_ref': evidence[2]},
 {'command': 'reviewer: four equivalent negative probes (4 incorrect allows)', 'status': 'FAIL', 'evidence_ref': evidence[2]}]
commands += [{'command': c['command'], 'status': 'PASS' if c['exitCode'] == 0 else 'FAIL', 'evidence_ref': evidence[2]} for c in results['checks']]
commands += [{'command': 'reviewer: exact-SHA HTTP/regression/type/lint/build and real PostgreSQL/OIDC/browser', 'status': 'NOT_RUN', 'evidence_ref': evidence[2]}]
report = {
 'schema_version': '2.1.0', 'report_id': 'VR-028401', 'work_item_id': 'ACI-0284', 'risk_level': 'HIGH',
 'scope': {'scope_type': 'PROJECT', 'tenant_id': 'GLOBAL', 'clinic_id': 'GLOBAL'},
 'implementation_principal': 'antigravity@host', 'validation_principal': 'codex@host', 'approval_principal': 'project_owner@ai-clinic-os',
 'validation_mode': 'STATIC_GOVERNANCE', 'commit_or_tree_ref': 'byte-snapshot-sha256:' + evidence[1]['integrity_sha256'],
 'commands': [c['command'] for c in commands], 'results': commands,
 'coverage': ['Fixed contract matrix v1 B-00 through B-07; see Markdown report', 'F01: missing immutable candidate and range', 'F02: independent self-test model divergence', 'F03: incomplete production identity lifecycle and audit evidence', f'{len(manifest)} byte-frozen inputs; 8 reference hashes match; no formal production PASS'],
 'unverified_items': results['notRun'] + ['Production security behavior is not disproved by defects in the standalone simulation model', 'GO_LIVE_WITHHELD and GL-OBS-5DAY remain active'],
 'conclusion': 'FAIL', 'evidence': evidence,
}
report['integrity_sha256'] = sha(json.dumps(report, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8'))
jsonschema.Draft202012Validator(json.loads((root / '.agents/schemas/validation-report.schema.json').read_text(encoding='utf-8'))).validate(report)
report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
for item in manifest:
 assert sha((base / 'snapshot' / item['path']).read_bytes()) == item['sha256']
for item in evidence:
 assert sha((root / item['uri'][7:]).read_bytes()) == item['integrity_sha256']
now = datetime.now(timezone.utc).isoformat()
handoff = f'''\n## codex@host — {now} — ACI-0284 / G1-01-B 第一轮静态预审 VR-028401

- 状态/目标：FAIL / REQUEST_CHANGES；工单保持 AWAITING_VALIDATION；完成本轮提交材料预审，正式 exact-SHA 复核未能开展。
- 结果：缺 Candidate/Parent/changed_paths；46项脚本仅独立模型，4个等价负例错误允许；14项HTTP模拟测试缺生产身份装配及吊销/禁用/邀请撤销重用/审计故障证据。固定矩阵B-00～B-07及F01～F03见 `.agents/work-items/validation-reports/ACI-0284-VR-028401.md` 和同名JSON。
- 变更：新增上述报告与 `.agents/work-items/evidence/ACI-0284-VR-028401/`；追加长期/工单交接，覆盖临时快照；业务与原审批不变。
- 实测：冻结{len(manifest)}输入；8引用hash匹配；冻结模型46/46 PASS；4独立负例均错误允许；共享树治理四检4/4 PASS；JSON Schema、自哈希、归档和报告引用核对PASS。正式隔离测试/type/lint/build/真库/OIDC/浏览器NOT_RUN，原因见报告。
- 数据归属/权限/审计/临床安全：只处理合成测试及治理材料，无患者数据、无业务写入、无政策放宽；Medplum/ERPNext归属不变。模型漏洞不等同线上漏洞；GO_LIVE_WITHHELD/GL-OBS-5DAY保留。
- 风险/下一步：antigravity@host按F01～F03和固定矩阵一次性根因返修、分层取证并固化候选，再交非实施者独立复核；不进入人类放行，不merge/push/deploy。建议技能：按需handoff。
'''
with (root / 'AI-HANDOFF.md').open('a', encoding='utf-8', newline='') as f: f.write(handoff)
with (root / '.agents/work-items/handoffs/ACI-0284.md').open('a', encoding='utf-8', newline='') as f: f.write(handoff)
Path('C:/Temp').mkdir(exist_ok=True)
Path('C:/Temp/ai-clinic-os-handoff.md').write_text(handoff.lstrip(), encoding='utf-8')
lock = root / 'AI-ONDUTY.md'
lock.write_text(f'''# AI On-Duty Lock

status: FREE
principal: null
claimed_at: null
released_at: {now}
last_activity_at: {now}
current_task: null
allowed_paths: []
initial_sha: null
result_sha: null
takeover_note: none
result_pointer: .agents/work-items/validation-reports/ACI-0284-VR-028401.json
remaining_risks: FAIL / REQUEST_CHANGES; missing Candidate/Parent/changed_paths; production IAM chain UNVERIFIED; GO_LIVE_WITHHELD and GL-OBS-5DAY active
next_action: antigravity@host repairs F01-F03 against fixed matrix B-00 through B-07, provides immutable candidate and layered evidence, then independent rereview
next_claimable_task: ACI-0284 remediation after VR-028401
''', encoding='utf-8')
summary = {'report_schema': 'PASS', 'report_self_hash': 'PASS', 'snapshot_hashes': f'PASS {len(manifest)}', 'report_references': 'PASS', 'self_hash_algorithm': 'SHA256 sorted-key compact UTF8 JSON excluding integrity_sha256'}
(base / 'report-verification.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
print(json.dumps(summary))
