"""Read-only Git/source acceptance preflight; output evidence only, no acceptance edits."""
import argparse,datetime,hashlib,json,subprocess
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--inputs',required=True);p.add_argument('--git-root',required=True);p.add_argument('--source',required=True);p.add_argument('--out',required=True);a=p.parse_args()
inputs=Path(a.inputs);repo=Path(a.git_root);out=Path(a.out);out.mkdir(parents=True,exist_ok=True)
H=lambda b:hashlib.sha256(b).hexdigest()
def selfhash(d):return H(json.dumps({k:v for k,v in d.items() if k!='integrity_sha256'},sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())
raw=[]
def read(rel):
 b=(inputs/rel).read_bytes();f=out/'inputs'/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b)
 raw.append({'path':rel,'sha256':H(b)});return json.loads(b.decode('utf-8-sig'))
def git(*args):return subprocess.check_output(['git',*args],cwd=repo)
maps={}
def tree(sha):
 if sha not in maps:maps[sha]={x.split(b'\t',1)[1].decode():x.split(b'\t',1)[0].split()[2].decode() for x in git('ls-tree','-rz',sha).split(b'\0') if x}
 return maps[sha]
def runtime(f):return f.startswith(('apps/','services/','packages/','infra/','.github/')) or f in ['pnpm-lock.yaml','package.json'] or f.startswith('.agents/scripts/') or f.startswith('.agents/schemas/')
current=tree(a.source);accepted=[];issues=[]
ids=[314,315,316,317,318,319,321,324,325,326,327]
for n in ids:
 id=f'ACI-{n:04}';apath=f'.agents/work-items/approvals/{id}-owner-final-acceptance.json';frpath=f'.agents/work-items/evidence/{id}-accepted-freeze.json'
 ap=read(apath);fr=read(frpath);sha=ap['accepted_candidate']['commit_sha'];tm=tree(sha)
 errors=[]
 if ap.get('integrity_sha256')!=selfhash(ap):errors.append('AP_SELF_HASH')
 if fr['candidate_sha']!=sha or git('rev-parse',fr['tag']+'^{commit}').decode().strip()!=sha:errors.append('FREEZE_TAG')
 if ap['accepted_candidate']['tree_sha']!=git('rev-parse',sha+'^{tree}').decode().strip():errors.append('TREE')
 refs=ap.get('accepted_validation_chain',[])+[ap['authorization_source_ref'],fr['owner_acceptance_ref']]
 for ref in refs:
  rel=ref['uri'][7:]
  if H((inputs/rel).read_bytes())!=ref['integrity_sha256']:errors.append('RAW_REF:'+rel)
  if rel.endswith('.json'):
   vr=read(rel)
   if 'report_id'in vr:
    if vr.get('integrity_sha256')!=selfhash(vr) or vr['conclusion']!='PASS' or vr['commit_or_tree_ref']!=sha or vr['implementation_principal']==vr['validation_principal']:errors.append('VR_BINDING:'+rel)
    for er in vr.get('evidence',[]):
     rel2=er['uri'][7:];b=(inputs/rel2).read_bytes();f=out/'inputs'/rel2;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b);raw.append({'path':rel2,'sha256':H(b)})
     if H(b)!=er['integrity_sha256']:errors.append('VR_RAW:'+rel2)
  else:
   b=(inputs/rel).read_bytes();f=out/'inputs'/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b);raw.append({'path':rel,'sha256':H(b)})
 pp=fr.get('candidate_pin_ref')
 if pp:
  pin=read(pp['uri'][7:]);
  if H((inputs/pp['uri'][7:]).read_bytes())!=pp['integrity_sha256']:errors.append('PIN_RAW')
  pinsha=pin.get('candidate_sha')
  if pinsha!=sha:errors.append('PIN_SHA')
  pinpaths=pin.get('paths',pin.get('files',[]))
  if isinstance(pinpaths,dict):pinpaths=[dict(v,path=k) for k,v in pinpaths.items()]
  for pp in pinpaths:
   if tm.get(pp['path'])!=pp.get('git_blob_id',pp.get('git_blob')):errors.append('PIN_BLOB:'+pp['path'])
  reviewed={x['path']:x for x in pinpaths if runtime(x['path'])}
 else:
  reviewed={f:{} for f in tm if f.startswith(('.agents/scripts/','.agents/schemas/')) or f in ['package.json','.github/workflows/agent-governance.yml']}
 accepted.append({'work_item_id':id,'acceptance_id':ap['acceptance_id'],'candidate_sha':sha,'tag':fr['tag'],'errors':errors,'reviewed_paths':reviewed,'tree':tm,'artifact_scope_note':ap.get('acceptance_scope',''),'remaining_gates':ap.get('remaining_gates',[])})
 if errors:issues.append({'id':id,'errors':errors})
# Batch-read exact objects to avoid shell quoting or path length limits.
objids=sorted(set(current.values())|{oid for row in accepted for oid in row['tree'].values()})
stream=subprocess.check_output(['git','cat-file','--batch'],input=('\n'.join(objids)+'\n').encode(),cwd=repo)
objects={};offset=0
for oid in objids:
 end=stream.index(b'\n',offset);header=stream[offset:end].split();size=int(header[2]);start=end+1;objects[oid]=stream[start:start+size];offset=start+size+1
registryp='.agents/work-items/evidence/ACI-0316-accepted-scope.json';registry=read(registryp)
baseline=tree(registry['candidate_sha']);entries=[];uncovered=[]
for f,oldhash in registry['files'].items():
 oldoid=baseline.get(f);newoid=current.get(f);row={'path':f,'baseline_sha256':oldhash,'current_sha256':H(objects[newoid]) if newoid else None}
 if not oldoid or H(objects[oldoid])!=oldhash:row['status']='BASELINE_REGISTRY_DRIFT';uncovered.append(f)
 elif oldoid==newoid:row['status']='EXACT_BASELINE'
 else:
  witnesses=[x for x in accepted if not x['errors'] and f in x['reviewed_paths'] and x['tree'].get(f)==newoid]
  row['status']='ACCEPTED_SUCCESSOR_BLOB' if witnesses else 'UNACCOUNTED_CHANGE';row['witnesses']=[x['work_item_id'] for x in witnesses]
  if not witnesses:uncovered.append(f)
 entries.append(row)
newfiles=[]
for f,oid in current.items():
 if (f.startswith(('apps/','services/','packages/')) or f=='pnpm-lock.yaml') and f not in registry['files']:
  witnesses=[x['work_item_id'] for x in accepted if not x['errors'] and f in x['reviewed_paths'] and x['tree'].get(f)==oid]
  newfiles.append({'path':f,'current_sha256':H(objects[oid]),'witnesses':witnesses,'status':'ACCEPTED_SUCCESSOR_BLOB' if witnesses else 'UNACCOUNTED_ADDITION'})
  if not witnesses:uncovered.append(f)
rows=[]
for x in accepted:
 equal=sum(current.get(f)==x['tree'].get(f) for f in x['reviewed_paths'])
 changed=[]
 for f in x['reviewed_paths']:
  if current.get(f)!=x['tree'].get(f):
   candidates=[y['work_item_id'] for y in accepted if not y['errors'] and y['work_item_id']>x['work_item_id'] and f in y['reviewed_paths'] and y['tree'].get(f)==current.get(f)]
   changed.append({'path':f,'status':'LATER_ACCEPTED_BLOB' if candidates else 'NEEDS_REVIEW','witnesses':candidates})
 rows.append({k:v for k,v in x.items() if k not in ['tree','reviewed_paths']}|{'reviewed_runtime_paths':len(x['reviewed_paths']),'exact_paths':equal,'later_paths':changed,'acceptance_metadata_in_source':f".agents/work-items/approvals/{x['work_item_id']}-owner-final-acceptance.json" in current})
gate=subprocess.run(['node','.agents/scripts/check-release-gate.mjs'],cwd=repo,capture_output=True,text=True)
(out/'release-gate.txt').write_text(gate.stdout+gate.stderr,encoding='utf-8')
result={'task':'ACI-0328','checked_source':a.source,'source_tree':git('rev-parse',a.source+'^{tree}').decode().strip(),'evidence_grade':'LOCAL_EXACT_GIT_BYTES_NOT_SEMANTIC_OR_PRODUCTION_VERIFICATION','baseline_required_items':registry['required_items'],'accepted_successors':rows,'baseline_files':entries,'added_files':newfiles,'integrity_issues':issues,'unaccounted_runtime_paths':uncovered,'summary':{'accepted_records':len(rows),'baseline_items':len(registry['required_items']),'baseline_paths':len(entries),'baseline_exact':sum(x['status']=='EXACT_BASELINE' for x in entries),'baseline_accepted_successor':sum(x['status']=='ACCEPTED_SUCCESSOR_BLOB' for x in entries),'added_paths':len(newfiles),'unaccounted_paths':len(uncovered)},'release_gate':{'exit_code':gate.returncode,'output':gate.stdout+gate.stderr,'status':'BLOCKED' if gate.returncode else 'LOCAL_SOURCE_ONLY_PASS'},'release':'BLOCKED_NO_DEPLOY','raw_inputs':list({x['path']:x for x in raw}.values())}
(out/'inclusion-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(result['summary'],ensure_ascii=False));print('Integrity issues',issues);print('Unaccounted paths',uncovered);print('Release gate',gate.returncode,(gate.stdout+gate.stderr).strip())
raise SystemExit(1 if issues or uncovered else 0)
