"""Read-only acceptance-inventory verification against real Git and frozen evidence.

Run from the governed isolated checkout: python <this file> [--negative].
No provider/database/remote access, writes, activation, or release invocation.
"""
from pathlib import Path
import json, hashlib, subprocess, base64, copy, sys
root=Path.cwd();ep='.agents/work-items/evidence/ACI-0352-'
def need(ok,code):
 if not ok:raise ValueError(code)
def H(b):return hashlib.sha256(b).hexdigest()
def canonical(d):return H(json.dumps({k:v for k,v in d.items()if k!='integrity_sha256'},sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())
def read(p):return json.loads((root/p).read_text(encoding='utf-8-sig'))
def raw(ref):
 need(ref['uri'].startswith('repo://'),'REF_URI');p=ref['uri'][7:]
 need(not p.startswith('/')and all(x not in['.','..','']for x in p.split('/'))and '\\'not in p and ':'not in p,'REF_PATH')
 b=(root/p).read_bytes();need(H(b)==ref['integrity_sha256'],'REF_BYTES');return b
gitcache={}
def git(*args):
 if args not in gitcache:gitcache[args]=subprocess.check_output(['git',*args],cwd=root)
 return gitcache[args]
def hashes(sha,predicate):
 names=[p.decode()for p in git('ls-tree','-rz','--name-only',sha).split(b'\0')if p and predicate(p.decode())]
 stream=subprocess.check_output(['git','cat-file','--batch'],cwd=root,input=('\n'.join(sha+':'+p for p in names)+'\n').encode());offset=0;out={}
 for p in names:
  end=stream.index(b'\n',offset);header=stream[offset:end].split();need(len(header)==3 and header[1]==b'blob','GIT_BLOB')
  size=int(header[2]);b=stream[end+1:end+1+size];offset=end+size+2;out[p]=H(b)
 return out
def verify(inv):
 need(canonical(inv)==inv['integrity_sha256'],'INVENTORY_SELF_HASH')
 sha=inv['checked_source'];need(git('rev-parse',sha+'^{tree}').decode().strip()==inv['source_tree'],'SOURCE_TREE')
 need(hashes(sha,lambda p:p.startswith(('apps/','packages/','services/'))or p=='pnpm-lock.yaml')==inv['files'],'BUSINESS_INVENTORY')
 need(hashes(sha,lambda p:p.startswith(('.agents/scripts/','.agents/schemas/','infra/','.github/'))or p=='package.json')==inv['controls'],'CONTROL_INVENTORY')
 old=json.loads(raw(inv['old_registry_ref']));need(set(old['files'])<=set(inv['files']),'BASELINE_DELETION')
 need(set(inv['previous_required_items'])<=set(inv['required_items']),'REQUIRED_OMISSION')
 ids={r['work_item_id']for r in inv['records']};need(len(ids)==len(inv['records'])and ids=={r['work_item_id']for r in inv['accepted_successors']},'RECORD_OMISSION')
 known={p.stem.replace('-owner-final-acceptance','')for p in(root/'.agents/work-items/approvals').glob('ACI-*-owner-final-acceptance.json')if 'ACI-0314'<=p.name[:8]<='ACI-0351'}
 need(ids==known,'ACCEPTED_ITEM_OMISSION')
 need(set(inv['required_items'])==set(inv['baseline_required_items'])|(ids-{'ACI-0314','ACI-0315'}),'REQUIRED_DENOMINATOR')
 graph=json.loads(raw(inv['evidence_graph_ref']));need(canonical(graph)==graph['integrity_sha256'],'GRAPH_SELF_HASH')
 for key,entry in graph['references'].items():
  original=entry['original_ref'];need(key==original['uri']+'#'+original['integrity_sha256'],'EDGE_KEY')
  origin=entry['origin'];b=git('cat-file','blob',origin['git_blob_id'])
  need(git('rev-parse',origin['source_commit']+':'+origin['path']).decode().strip()==origin['git_blob_id'],'ORIGIN_BINDING')
  need(H(b)==original['integrity_sha256']==entry['raw_sha256'],'ORIGINAL_EVIDENCE_BYTES')
  if origin['kind']=='COMMITTED_REPOSITORY_BYTES':need((root/origin['path']).read_bytes()==b,'CURRENT_ORIGINAL_DRIFT')
  else:
   capsule=json.loads(raw(origin['capsule_ref']));need(canonical(capsule)==capsule['integrity_sha256']and base64.b64decode(capsule['content_base64'],validate=True)==b,'CAPSULE_BYTES')
 for row in inv['records']:
  for rr in[row['acceptance_ref'],row['freeze_ref'],row['pin_ref']]:
   if rr:need(rr['uri']+'#'+rr['integrity_sha256']in graph['references'],'RECORD_GRAPH_OMISSION')
  def original(rr):return json.loads(git('cat-file','blob',graph['references'][rr['uri']+'#'+rr['integrity_sha256']]['origin']['git_blob_id']))
  ap=original(row['acceptance_ref']);fr=original(row['freeze_ref'])
  need(canonical(ap)==ap['integrity_sha256'],'ACCEPTANCE_SELF_HASH')
  if 'integrity_sha256'in fr:need(canonical(fr)==fr['integrity_sha256'],'FREEZE_SELF_HASH')
  need(ap['work_item_id']==row['work_item_id']and ap['accepted_candidate']['commit_sha']==row['candidate_sha']and ap['accepted_candidate']['tree_sha']==row['tree_sha'],'ACCEPTANCE_VERSION')
  need(ap['acceptance_granted']and ap['acceptance_principal']=='project_owner@ai-clinic-os'and ap['implementation_principal']!=ap['validation_principal'],'ACCEPTANCE_SEPARATION')
  need(git('rev-parse',row['tag']+'^{commit}').decode().strip()==row['candidate_sha']==fr['candidate_sha'],'FROZEN_TAG')
  need(git('rev-parse',row['candidate_sha']+'^{tree}').decode().strip()==row['tree_sha'],'CANDIDATE_TREE')
  need(raw(row['original_work_item_ref'])==git('cat-file','blob',row['original_work_item_git_blob']),'FROZEN_WORK_BYTES')
  need(git('rev-parse',row['candidate_sha']+':.agents/work-items/'+row['work_item_id']+'.json').decode().strip()==row['original_work_item_git_blob'],'WORK_CANDIDATE_BINDING')
  for rr in ap['accepted_validation_chain']:
   vr=original(rr);need(canonical(vr)==vr['integrity_sha256']and vr['report_id']==ap['accepted_candidate']['validation_report']and vr['conclusion']=='PASS'and vr['commit_or_tree_ref']==row['candidate_sha']and vr['work_item_id']==row['work_item_id']and vr['validation_principal']==ap['validation_principal']and vr['implementation_principal']==ap['implementation_principal']and all(x['status']=='PASS'for x in vr['results']),'INDEPENDENT_REVIEW')
 for listname,coll in[('business_changes','files'),('control_changes','controls')]:
  for changed in inv[listname]:
   need(changed['accepted_work_item_id']in ids and inv[coll].get(changed['path'])==changed['current_sha256'],'CHANGE_ACCEPTANCE')
   row=next(x for x in inv['records']if x['work_item_id']==changed['accepted_work_item_id']);pin=original(row['pin_ref'])
   entries=pin.get('paths',pin.get('files'));entries=entries if isinstance(entries,list)else[{'path':p,**v}for p,v in entries.items()]
   need(any(e['path']==changed['path']and e.get('git_blob_sha256',e.get('raw_sha256'))==changed['current_sha256']for e in entries),'CHANGE_NOT_IN_ACCEPTED_PIN')
   works=[json.loads(raw(row['original_work_item_ref']))]
   for support in row['supporting_work_items']:works.append(json.loads(git('show',row['candidate_sha']+':.agents/work-items/'+support['work_item_id']+'.json')))
   need(any(any(a==changed['path']or(a.endswith('*')and '*'not in a[:-1]and changed['path'].startswith(a[:-1]))for a in w['allowed_paths'])for w in works),'CHANGE_OUTSIDE_AUTHORIZATION')
 for rr in graph.get('supplementary_capsules',[]):
  capsule=json.loads(raw(rr));need(canonical(capsule)==capsule['integrity_sha256'],'SUPPLEMENTARY_SELF_HASH')
  b=base64.b64decode(capsule['content_base64'],validate=True);need(H(b)==capsule['raw_sha256']and b==git('cat-file','blob',capsule['git_blob_id']),'SUPPLEMENTARY_ORIGINAL_BYTES')
 need(inv['activation_authorized']is False,'UNAUTHORIZED_ACTIVATION')
 return {'result':'PASS','accepted_records':len(ids),'required_items':len(inv['required_items']),'business_paths':len(inv['files']),'control_paths':len(inv['controls']),'original_reference_edges':len(graph['references'])}
def resign(d):d['integrity_sha256']=canonical(d)
inv=read(ep+'inclusion-result.json');result=verify(inv)
if '--negative'in sys.argv:
 cases=[]
 def reject(label,mutate,expected):
  d=copy.deepcopy(inv);mutate(d);resign(d)
  try:verify(d)
  except ValueError as e:need(str(e)==expected,label+':'+str(e));cases.append({'case':label,'rejection':str(e)})
  else:raise ValueError(label+':UNEXPECTED_PASS')
 reject('missing_business_path',lambda d:d['files'].pop(next(iter(d['files']))),'BUSINESS_INVENTORY')
 reject('altered_business_byte',lambda d:d['files'].__setitem__(next(iter(d['files'])),'0'*64),'BUSINESS_INVENTORY')
 reject('missing_control_path',lambda d:d['controls'].pop(next(iter(d['controls']))),'CONTROL_INVENTORY')
 reject('missing_legacy_obligation',lambda d:d['required_items'].remove(d['previous_required_items'][0]),'REQUIRED_OMISSION')
 reject('omitted_accepted_record',lambda d:d['records'].pop(),'RECORD_OMISSION')
 reject('wrong_exact_candidate',lambda d:d['records'][-1].__setitem__('candidate_sha',d['records'][-2]['candidate_sha']),'ACCEPTANCE_VERSION')
 reject('unreviewed_inventory_activation',lambda d:d.__setitem__('activation_authorized',True),'UNAUTHORIZED_ACTIVATION')
 result['negative_cases']=cases
print(json.dumps(result,ensure_ascii=False))
