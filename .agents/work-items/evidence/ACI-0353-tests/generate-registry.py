from pathlib import Path
import json, hashlib, subprocess, datetime, copy
root=Path('D:/chengxu/Clinic Management System')
wt=Path('C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System')
wp='.agents/work-items/';ep=wp+'evidence/ACI-0353-';base='c4488b8f948f86b5f48bb6fbf591d65c705d612a'
now=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()
H=lambda b:hashlib.sha256(b).hexdigest()
def read(r,p):return json.loads((r/p).read_text(encoding='utf-8-sig'))
def write(r,p,d):
 f=r/p;f.parent.mkdir(parents=True,exist_ok=True)
 if isinstance(d,bytes):f.write_bytes(d)
 else:f.write_text(d if isinstance(d,str)else json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
def seal(d):
 d=copy.deepcopy(d);d.pop('integrity_sha256',None);d['integrity_sha256']=H(json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode());return d
def ref(r,p):return {'uri':'repo://'+p,'integrity_sha256':H((r/p).read_bytes())}
def git(*a,r=wt):return subprocess.check_output(['git',*a],cwd=r)
def blobmap(sha):return {x.split(b'\t',1)[1].decode():x.split(b'\t',1)[0].split()[2].decode()for x in git('ls-tree','-rz',sha).split(b'\0')if x}
def command(a,r=wt):
 p=subprocess.run(a,cwd=r,capture_output=True,text=True,encoding='utf-8',errors='backslashreplace');return p.returncode,p.stdout+p.stderr
base='c4488b8f948f86b5f48bb6fbf591d65c705d612a';ep=wp+'evidence/ACI-0353-';custody=ep+'custody'
source=git('rev-parse','HEAD').decode().strip();m=blobmap(source);cache={};maps={source:m}
batch=subprocess.Popen(['git','cat-file','--batch'],cwd=wt,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
original_blobmap=blobmap
def blobmap(sha):
 if sha not in maps:maps[sha]=original_blobmap(sha)
 return maps[sha]
def b(oid):
 if oid not in cache:
  batch.stdin.write((oid+'\n').encode());batch.stdin.flush();header=batch.stdout.readline().split();assert header[1]==b'blob';size=int(header[2]);cache[oid]=batch.stdout.read(size);assert batch.stdout.read(1)==b'\n'
 return cache[oid]
invp=wp+'evidence/ACI-0352-inclusion-result.json';inv=read(wt,invp);graph=read(wt,inv['evidence_graph_ref']['uri'][7:])['references'];copied={};contexts={}
def find(rr,sha=None):
 p=rr['uri'][7:];expected=rr['integrity_sha256'];key=rr['uri']+'#'+expected
 if key in graph:
  origin=graph[key]['origin'];raw=b(origin['git_blob_id']);assert H(raw)==expected
  return raw,{'source_commit':origin['source_commit'],'path':origin['path'],'git_blob_id':origin['git_blob_id']}
 for q in[p]+[x for x in m if x.endswith('/'+p)]:
  if q in m:
   raw=b(m[q])
   if H(raw)==expected:return raw,{'source_commit':source,'path':q,'git_blob_id':m[q]}
 if sha:
  sm=blobmap(sha)
  if p in sm and H(b(sm[p]))==expected:return b(sm[p]),{'source_commit':sha,'path':p,'git_blob_id':sm[p]}
 raise AssertionError('Original evidence unreachable: '+p+' '+expected)
def capture(rr,sha=None,recursive=True):
 p=rr['uri'][7:];raw,origin=find(rr,sha)
 if p in copied:assert copied[p]['raw_sha256']==H(raw),'conflicting original '+p;return
 write(wt,custody+'/'+p,raw);copied[p]={'raw_sha256':H(raw),**origin}
 if recursive and p.endswith('.json'):walk(json.loads(raw.decode('utf-8-sig')),sha)
def walk(v,sha):
 if isinstance(v,dict)and str(v.get('uri','')).startswith('repo://')and'integrity_sha256'in v:capture({k:v[k]for k in['uri','integrity_sha256']},sha)
 elif isinstance(v,(list,dict)):
  for x in v.values()if isinstance(v,dict)else v:walk(x,sha)
records=[]
old=read(wt,wp+'evidence/ACI-0329-accepted-scope-v2.json')
for prior in inv['records']:
 id=prior['work_item_id'];sha=prior['candidate_sha']
 for rr in[prior['acceptance_ref'],prior['freeze_ref'],prior['pin_ref']]:
  if rr:capture(rr,sha)
 raw=git('show',sha+':'+wp+id+'.json');p='_frozen_work_items/'+id+'.json';write(wt,custody+'/'+p,raw);wf={'uri':'repo://'+p,'integrity_sha256':H(raw)}
 supporting=prior['supporting_work_items']
 for s in supporting:
  capture(s['work_item_ref'],sha,False);work=json.loads(find(s['work_item_ref'],sha)[0]);capture(work['human_gate_record'],sha)
 records.append({'work_item_id':id,'candidate_sha':sha,'acceptance_ref':prior['acceptance_ref'],'freeze_ref':prior['freeze_ref'],'pin_ref':prior['pin_ref'],'work_item_ref':wf,'supporting_work_items':supporting})
 print(id+' exact authority copied',flush=True)
id='ACI-0352';ap=ref(wt,wp+'approvals/'+id+'-owner-final-acceptance.json');fr=ref(wt,wp+'evidence/'+id+'-accepted-freeze.json');pinref=ref(wt,wp+'evidence/'+id+'-candidate.json')
for rr in[ap,fr,pinref]:capture(rr,base)
p='_frozen_work_items/'+id+'.json';raw=git('show',base+':'+wp+id+'.json');write(wt,custody+'/'+p,raw)
records.append({'work_item_id':id,'candidate_sha':base,'acceptance_ref':ap,'freeze_ref':fr,'pin_ref':pinref,'work_item_ref':{'uri':'repo://'+p,'integrity_sha256':H(raw)},'supporting_work_items':[]})
pred=old['predecessor_ref'];legacy=read(wt,pred['uri'][7:]);required=sorted(legacy['required_items']+[r['work_item_id']for r in records if r['work_item_id']not in['ACI-0314','ACI-0315']]+['ACI-0353'])
assert len(records)==35 and len(required)==43 and len(set(required))==43 and set(inv['required_items'])<=set(required)
reg=seal({'schema_version':'2.0.0','scope_id':'W02-W24-COMPLETE-ACCEPTED-SUCCESSORS-ACI0353','candidate_sha':base,'tree_sha':git('rev-parse',base+'^{tree}').decode().strip(),'source_acceptance_ref':ap,'evidence_root':custody,'predecessor_ref':pred,'inventory_ref':ref(wt,invp),'records':records,'required_items':required,'files':inv['files'],'scope_work_item_id':'ACI-0353'})
rp=ep+'accepted-scope-v2.json';write(wt,rp,reg)
write(wt,ep+'prior-active-selector.json',git('show',base+':'+wp+'evidence/accepted-scope-active.json'))
selector=read(wt,wp+'evidence/accepted-scope-active.json');selector.update(registry_ref=ref(wt,rp),activation_acceptance_ref=None);write(wt,wp+'evidence/accepted-scope-active.json',selector)
write(wt,ep+'custody-index.json',seal({'work_item_id':'ACI-0353','source_inventory_ref':ref(wt,invp),'accepted_source_sha':base,'evidence_root':custody,'original_refs':copied,'frozen_work_items':[{'work_item_id':r['work_item_id'],'candidate_sha':r['candidate_sha'],'work_item_ref':r['work_item_ref']}for r in records],'raw_reference_rewritten':False,'original_control_acceptances_preserved':['ACI-0329','ACI-0330','ACI-0332','ACI-0333','ACI-0334'],'activation_authorized':False}))
print(json.dumps({'registry_created':rp,'acceptances':len(records),'mandatory_items':len(required),'business_paths':len(reg['files']),'control_paths':len(inv['controls']),'original_refs':len(copied),'activation_acceptance_ref':None}),flush=True)

batch.stdin.close();batch.wait()
