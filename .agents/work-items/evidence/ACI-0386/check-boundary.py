"""Verify raw observation custody and full original denominators; never grant release."""
from pathlib import Path
import collections,hashlib,json,subprocess,zipfile
ROOT=Path(__file__).resolve().parents[4]; E=ROOT/'.agents/work-items/evidence/ACI-0386'
def h(b):return hashlib.sha256(b).hexdigest()
def canonical(v):return h(json.dumps({k:x for k,x in v.items() if k!='integrity_sha256'},sort_keys=True,ensure_ascii=False,separators=(',',':')).encode())
def load(p):return json.loads(p.read_bytes())
def git(*a):return subprocess.check_output(['git',*a],cwd=ROOT)
audit=load(E/'work-item-audit.json');matrix=load(E/'v1-reuse-matrix.json');roles=load(E/'aci0305-scope-responsibility-evidence.json')
for v in [audit,matrix,roles]:assert canonical(v)==v['integrity_sha256']
archive=E/'observed-governance-records.zip';assert h(archive.read_bytes())==audit['raw_archive_sha256']
with zipfile.ZipFile(archive) as z:
    assert len(z.namelist())==audit['raw_archive_members']==902
    for name in z.namelist():assert name==h(z.read(name))+'.json';json.loads(z.read(name))
    ids=[]
    for r in audit['records']:
        ids.append(r['work_item_id']);b=z.read(r['work_item_custody']['archive_member']);w=json.loads(b)
        assert h(b)==r['work_item_custody']['raw_sha256'] and w['work_item_id']==r['work_item_id'] and w.get('status','UNKNOWN')==r['declared_status']
        assert (canonical(w)==w.get('integrity_sha256'))==r['canonical_self_hash_ok']
        assert r['candidate_pass_claim'] is False
    assert len(ids)==len(set(ids))==255
    assert dict(collections.Counter(r['declared_status'] for r in audit['records']))==audit['declared_status_counts']
assert audit['overall_pass'] is False and matrix['release_authorized'] is False and matrix['all_requirements_closed'] is False
queue=json.loads(git('show',matrix['exact_source_observed']+':docs/governance/ACI-0313-EXECUTION-QUEUE.json'))
assert len(queue['tasks'])==matrix['card_count']==30 and len(queue['findings'])==matrix['finding_count']==55 and len(queue['original_scope_crosswalk'])==matrix['original_scope_count']==57 and len(queue['release_batches'])==matrix['release_batch_count']==8
assert {x['task_id'] for x in matrix['cards']}=={x['id'] for x in queue['tasks']}
for task,card in zip(queue['tasks'],matrix['cards']):
    assert task['id']==card['task_id'] and task['scope']==card['frozen_scope'] and task['acceptance_contract']==card['frozen_exit_contract'] and task['depends_on']==card['depends_on']
    assert card['overall_closed'] is False and card['reuse_anchors']
proofs={x['path']:x for c in matrix['cards'] for x in c['reuse_anchors']};assert len(proofs)==52
payload=''.join(matrix['exact_source_observed']+':'+p+'\n' for p in proofs).encode();raw=subprocess.check_output(['git','cat-file','--batch'],cwd=ROOT,input=payload);at=0
for p,proof in proofs.items():
    end=raw.index(b'\n',at);parts=raw[at:end].split();size=int(parts[2]);b=raw[end+1:end+1+size];at=end+2+size
    assert h(b)==proof['raw_sha256'] and parts[0].decode()==proof['git_blob_oid'] and proof['claim']=='SOURCE_PRESENT_ONLY_TESTS_NOT_EXECUTED'
for p,digest in matrix['input_hashes'].items():assert h(git('show',matrix['exact_source_observed']+':'+p))==digest
assert h(git('show',matrix['exact_source_observed']+':docs/governance/REQUEST-FULFILLMENT-LEDGER.json'))==matrix['ledger_before_audit_hash']
for r in roles['originals']:assert h((E/r['custody_file']).read_bytes())==r['raw_sha256']
assert roles['r4_document_frame']['business_changes']==0 and roles['historical_principal_status']=='DISPUTED' and roles['owner_correction_granted'] is False
assert roles['recorded_roles']['vr030503_implementation']=='antigravity@host' and roles['recorded_roles']['vr030504_implementation']=='codex@host'
assert len(roles['preserved_paths'])==23
print('V1_REUSE_BOUNDARY=PASS cards=30 findings=55 scopes=57 batches=8 workitems=255 custody=902 source_anchors=52; OBSERVATION_ONLY RELEASE_BLOCKED')
