import hashlib
import json
import subprocess
from pathlib import Path
import jsonschema

root = Path.cwd()
sha = lambda b: hashlib.sha256(b).hexdigest()
canonical = lambda value: json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
def visit(value):
    if isinstance(value, dict):
        if isinstance(value.get('uri'), str) and value['uri'].startswith('repo://'):
            target = root / value['uri'][7:]
            assert sha(target.read_bytes()) == value['integrity_sha256'], str(target)
        for child in value.values(): visit(child)
    elif isinstance(value, list):
        for child in value: visit(child)

for rel, name in [
    ('.agents/work-items/ACI-0284.json', 'work-item'),
    ('.agents/work-items/task-requests/ACI-0284.json', 'task-request'),
    ('.agents/work-items/agent-outputs/ACI-0284.json', 'agent-output'),
]:
    obj = json.loads((root / rel).read_text(encoding='utf-8'))
    schema = json.loads((root / '.agents/schemas' / (name + '.schema.json')).read_text(encoding='utf-8'))
    jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker()).validate(obj)
    expected = obj['integrity_sha256']
    assert sha(canonical({k:v for k,v in obj.items() if k != 'integrity_sha256'})) == expected
    visit(obj)
archive = root / '.agents/work-items/evidence/ACI-0284-VR-028401'
manifest = json.loads((archive / 'snapshot-manifest.json').read_text(encoding='utf-8'))
for row in manifest:
    assert sha((archive / 'snapshot' / row['path']).read_bytes()) == row['sha256'], row['path']
visit(json.loads((root / '.agents/work-items/evidence/ACI-0284-repair/check-results.json').read_text(encoding='utf-8')))
old_report = json.loads((root / '.agents/work-items/validation-reports/ACI-0284-VR-028401.json').read_text(encoding='utf-8'))
visit(old_report['evidence'])
print('CURRENT_SCHEMA_SELF_HASH_REPO_REFS=PASS')
print('ORIGINAL_VR028401_ARCHIVE=PASS 28/28')
print('CURRENT_HEAD=' + subprocess.check_output(['git','rev-parse','HEAD'], encoding='utf-8').strip())
