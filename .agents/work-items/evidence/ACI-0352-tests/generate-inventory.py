exec(open('C:/Temp/aci0341-start.py',encoding='utf-8').read().split("assert '- 状态：FREE'")[0])
base='575025844a8d5bfca05adf14230c7dcd3bf7b1e8';ep=wp+'evidence/ACI-0352-'
import fnmatch, base64
source=git('rev-parse','HEAD').decode().strip()
current=blobmap(source);cache={};maps={source:current}
batch=subprocess.Popen(['git','cat-file','--batch'],cwd=wt,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
original_blobmap=blobmap
def blobmap(sha):
 if sha not in maps:maps[sha]=original_blobmap(sha)
 return maps[sha]
def bytes_for(oid):
 if oid not in cache:
  batch.stdin.write((oid+'\n').encode());batch.stdin.flush();header=batch.stdout.readline().split();assert header[1]==b'blob';size=int(header[2]);cache[oid]=batch.stdout.read(size);assert batch.stdout.read(1)==b'\n'
 return cache[oid]
def body(sha,p):return bytes_for(blobmap(sha)[p])
oldp=wp+'evidence/ACI-0349-accepted-scope-v2.json';old=read(wt,oldp)
legacy=read(wt,old['predecessor_ref']['uri'][7:])
selp=wp+'evidence/accepted-scope-active.json';selector=read(wt,selp)
graph={};capsules={};closures={}
def resolve(rr,hint='',sha=None):
 p=rr['uri'][7:];expected=rr['integrity_sha256']
 options=list(dict.fromkeys([hint+'/'+p if hint else p,p]+[x for x in current if x.endswith('/'+p)]))
 for q in options:
  if q in current:
   b=bytes_for(current[q])
   if H(b)==expected:return b,{'kind':'COMMITTED_REPOSITORY_BYTES','source_commit':source,'path':q,'git_blob_id':current[q]}
 if sha:
  m=blobmap(sha)
  if p in m:
   b=bytes_for(m[p])
   if H(b)==expected:
    cp=ep+'custody-capsules/'+expected+'.json'
    capsule=seal({'original_uri':rr['uri'],'raw_sha256':expected,'source_commit':sha,'git_blob_id':m[p],'encoding':'base64','content_base64':base64.b64encode(b).decode()})
    if cp not in capsules:write(wt,cp,capsule);capsules[cp]=expected
    return b,{'kind':'ACCEPTED_GIT_BLOB_CAPSULE','source_commit':sha,'path':p,'git_blob_id':m[p],'capsule_ref':ref(wt,cp)}
 raise AssertionError('unreachable original: '+p+' hash '+expected)
def walk(v,hint,sha,seen):
 if isinstance(v,dict)and str(v.get('uri','')).startswith('repo://')and 'integrity_sha256'in v:
  key=v['uri']+'#'+v['integrity_sha256']
  if key in seen:return
  seen.add(key)
  if key in graph:b=bytes_for(graph[key]['origin']['git_blob_id'])
  else:
   b,origin=resolve(v,hint,sha);graph[key]={'original_ref':{k:v[k]for k in ['uri','integrity_sha256']},'raw_sha256':H(b),'origin':origin}
  if v['uri'].endswith('.json'):
   d=json.loads(b.decode('utf-8-sig'));walk(d,hint,sha,seen)
 elif isinstance(v,(dict,list)):
  for x in v.values()if isinstance(v,dict)else v:walk(x,hint,sha,seen)
records=[];witnesses={};accepted=[]
oldrecords={x['work_item_id']:x for x in old['records']}
ids=sorted(set(oldrecords)|{f'ACI-{n:04}'for n in [349,350,351]})
assert len(ids)==34
def matches(w,p):return any(a==p or(a.endswith('*')and '*'not in a[:-1]and p.startswith(a[:-1]))for a in w['allowed_paths'])
for id in ids:
 rec=oldrecords.get(id);hint=old['evidence_root']if rec else ''
 apref=rec['acceptance_ref']if rec else ref(wt,wp+'approvals/'+id+'-owner-final-acceptance.json')
 apbytes,origin=resolve(apref,hint);ap=json.loads(apbytes)
 assert ap==seal(ap)and ap['work_item_id']==id and ap['acceptance_granted']is True and ap['acceptance_principal']=='project_owner@ai-clinic-os'
 assert ap['implementation_principal']!=ap['validation_principal'] and ap['acceptance_principal']not in[ap['implementation_principal'],ap['validation_principal']]
 sha=ap['accepted_candidate']['commit_sha'];tree=git('rev-parse',sha+'^{tree}').decode().strip();assert tree==ap['accepted_candidate']['tree_sha']
 relation=subprocess.run(['git','merge-base','--is-ancestor',sha,base],cwd=wt,capture_output=True).returncode
 assert relation in [0,1]
 frref=rec['freeze_ref']if rec else ref(wt,wp+'evidence/'+id+'-accepted-freeze.json');fr=json.loads(resolve(frref,hint,sha)[0])
 assert fr['candidate_sha']==sha and fr['work_item_id']==id and fr['owner_acceptance_ref']==apref
 assert git('rev-parse',fr['tag']+'^{commit}').decode().strip()==sha
 for vrref in ap['accepted_validation_chain']:
  vr=json.loads(resolve(vrref,hint,sha)[0]);assert vr==seal(vr)
  assert vr['conclusion']=='PASS'and vr['commit_or_tree_ref']==sha and vr['work_item_id']==id and vr['validation_principal']==ap['validation_principal']and vr['implementation_principal']==ap['implementation_principal']and all(x['status']=='PASS'for x in vr['results'])
 seen=set();walk(apref,hint,sha,seen);walk(frref,hint,sha,seen)
 original=body(sha,wp+id+'.json');work=json.loads(original)
 assert work['work_item_id']==id and work['implementation_principal']==ap['implementation_principal']
 fp=ep+'frozen-work-items/'+id+'.json';write(wt,fp,original)
 supporting=rec['supporting_work_items']if rec else []
 if id=='ACI-0340':supporting=[{'work_item_id':'ACI-0339','work_item_ref':{'uri':'repo://'+wp+'ACI-0339.json','integrity_sha256':H(body(sha,wp+'ACI-0339.json'))}}]
 works=[work]
 for support in supporting:
  b,_=resolve(support['work_item_ref'],hint,sha);sw=json.loads(b);assert H(body(sha,wp+support['work_item_id']+'.json'))==H(b)
  assert sw['implementation_principal']==ap['implementation_principal'];works.append(sw);walk(sw['human_gate_record'],hint,sha,seen)
 # The existing scope contract authenticates frozen WorkItem bytes and supporting
 # authorization, not every historic Output/Task transitively linked by WorkItems.
 # Preserve original bytes and record that narrower authority graph explicitly.
 if work.get('human_gate_record'):walk(work['human_gate_record'],hint,sha,seen)
 pinref=fr.get('candidate_pin_ref');pin=json.loads(resolve(pinref,hint,sha)[0])if pinref else None
 if pin:
  assert pin['candidate_sha']==sha
  if 'integrity_sha256'in pin:assert pin==seal(pin)
  entries=pin.get('paths',pin.get('files'));entries=entries if isinstance(entries,list)else[{'path':p,**v}for p,v in entries.items()]
  m=blobmap(sha)
  for e in entries:
   p=e['path']
   if p.startswith(('apps/','packages/','services/','.agents/scripts/','.agents/schemas/','infra/','.github/'))or p in['pnpm-lock.yaml','package.json']:
    raw=H(bytes_for(m[p]));assert raw==e.get('git_blob_sha256',e.get('raw_sha256'))
    authorized=any(matches(w,p)for w in works)or raw in witnesses.get(p,{})
    # Older aggregate pins have documented supporting WorkItems; reject unapproved new source bytes.
    if authorized:witnesses.setdefault(p,{})[raw]=id
 records.append({'work_item_id':id,'candidate_sha':sha,'tree_sha':tree,'source_relation':'ANCESTOR'if relation==0 else'ACCEPTED_SIDE_BRANCH_BYTE_INCLUSION_REQUIRED','acceptance_id':ap['acceptance_id'],'tag':fr['tag'],'acceptance_ref':apref,'acceptance_storage_root':hint,'freeze_ref':frref,'pin_ref':pinref,'original_work_item_ref':ref(wt,fp),'original_work_item_git_blob':blobmap(sha)[wp+id+'.json'],'supporting_work_items':supporting,'evidence_closure_keys':sorted(seen),'acceptance_scope':ap['acceptance_scope'],'release_obligation':ap.get('release_obligation'),'remaining_gates':ap.get('remaining_gates',[]),'errors':[]})
 accepted.append({'work_item_id':id,'candidate_sha':sha,'acceptance_id':ap['acceptance_id'],'tag':fr['tag']})
 print(id+' exact acceptance/independent review/tag/original checked',flush=True)
bm=blobmap(base)
business=lambda p:p.startswith(('apps/','packages/','services/'))or p=='pnpm-lock.yaml'
control=lambda p:p.startswith(('.agents/scripts/','.agents/schemas/','infra/','.github/'))or p=='package.json'
files={p:H(bytes_for(b))for p,b in bm.items()if business(p)};controls={p:H(bytes_for(b))for p,b in bm.items()if control(p)}
assert len(files)==876 and len(controls)==163 and set(old['files'])<=set(files)
oldcontrolsha=base;ocm=blobmap(oldcontrolsha);oldcontrols={p:H(bytes_for(b))for p,b in ocm.items()if control(p)}
assert set(oldcontrols)<=set(controls)
bc=[];cc=[]
for collection,prior,out in[(files,old['files'],bc),(controls,oldcontrols,cc)]:
 for p,raw in collection.items():
  if prior.get(p)!=raw:
   assert raw in witnesses.get(p,{}),'unreviewed/unauthorized source '+p
   out.append({'path':p,'previous_sha256':prior.get(p),'current_sha256':raw,'accepted_work_item_id':witnesses[p][raw]})
assert controls==read(wt,wp+'evidence/ACI-0341-inclusion-result.json')['controls']
previous_required=old['required_items']
required=sorted(set(legacy['required_items'])|{x for x in ids if x not in['ACI-0314','ACI-0315']})
assert set(previous_required)<=set(required)and len(required)==41
inventory=seal({'schema_version':'1.0.0','work_item_id':'ACI-0352','status':'INVENTORY_CANDIDATE_AWAITING_INDEPENDENT_REVIEW','checked_source':base,'source_tree':git('rev-parse',base+'^{tree}').decode().strip(),'source_acceptance_ref':ref(wt,wp+'approvals/ACI-0351-owner-final-acceptance.json'),'old_registry_ref':ref(wt,oldp),'old_selector_ref':ref(wt,selp),'baseline_required_items':legacy['required_items'],'previous_required_items':previous_required,'required_items':required,'accepted_successors':accepted,'records':records,'files':files,'controls':controls,'business_changes':bc,'control_changes':cc,'evidence_graph_ref':{'uri':'repo://'+ep+'original-evidence-graph.json','integrity_sha256':''},'evidence_grade':'LOCAL_EXACT_ACCEPTED_GIT_BYTES_NOT_REMOTE_CI_CLINICAL_OR_PRODUCTION','activation_authorized':False,'production_status':'GO_LIVE_WITHHELD'})
gp=ep+'original-evidence-graph.json';write(wt,gp,seal({'schema_version':'1.0.0','work_item_id':'ACI-0352','recorded_source':source,'references':graph,'capsules':capsules,'original_references_changed':False}));inventory['evidence_graph_ref']=ref(wt,gp);write(wt,ep+'inclusion-result.json',seal(inventory))
print(json.dumps({'result':'PASS','accepted_records':len(records),'required_items':len(required),'business':len(files),'controls':len(controls),'business_changes':len(bc),'control_changes':len(cc),'original_reference_edges':len(graph),'raw_byte_capsules':len(capsules),'new_scope_activated':False}),flush=True)

batch.stdin.close();batch.wait()
