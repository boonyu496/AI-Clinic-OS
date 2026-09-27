import pathlib,subprocess,hashlib,json,shutil,datetime
root=pathlib.Path.cwd(); evidence=root/'.agents/work-items/evidence/ACI-0285-VR-028501'; snap=pathlib.Path('C:/Temp/clinic-aci0285-vr028501-frozen')
if snap.exists(): raise RuntimeError('Snapshot already exists; do not overwrite')
snap.mkdir()
files=subprocess.check_output(['git','ls-files','-co','--exclude-standard','-z']).decode().split('\0')
entries=[]
for rel in sorted(set(files)):
 if not rel or rel.startswith(('output/','third-party-reference/','.agents/work-items/evidence/ACI-0285-VR-028501/')) or pathlib.Path(rel).name.startswith('.env'): continue
 src=root/rel
 if not src.is_file(): continue
 dst=snap/rel; dst.parent.mkdir(parents=True,exist_ok=True); data=src.read_bytes(); dst.write_bytes(data)
 entries.append({'path':rel,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)})
manifest={'review_mode':'BYTE_FROZEN_PREFLIGHT_NOT_EXACT_SHA','candidate_sha':None,'parent_sha':None,'declared_changed_paths':None,'shared_head':subprocess.check_output(['git','rev-parse','HEAD']).decode().strip(),'snapshot':str(snap),'created_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'files':entries}
(evidence/'input-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(evidence/'shared-git-status.txt').write_bytes(subprocess.check_output(['git','status','--short']))
requirements=[('CC-00','INDEPENDENT-REVIEW-PROTOCOL 0.1/steps 1-2','exact Candidate/Parent/changed_paths and immutable evidence','clean detached checkout','FAIL'),('CC-01','WorkItem acceptance 1; AGENTS data ownership','Medplum Patient create/search; same-name duplicate/missing phone candidates','adapter contract + real integration if claimed','UNVERIFIED'),('CC-02','WorkItem acceptance 2-3; docs/02 invariant 5','human confirmation durable scoped actor-bound receipt; tamper/expiry/replay','route + persistence and fault injection','UNVERIFIED'),('CC-03','WorkItem acceptance 4; forbidden_actions 3','No-Appointment Quick Visit; authorized doctor + PHYSICIAN; Encounter in-progress','production route and adapter contract','UNVERIFIED'),('CC-04','WorkItem acceptance 5; AGENTS tenant isolation','cross-tenant/cross-clinic deny every resource operation','authorization + scoped adapter negative tests','UNVERIFIED'),('CC-05','WorkItem acceptance 6; docs/10 audit; AGENTS integration reliability','audit failure leaves no receipt/binding; unknown outcome safely reconcile','fault injection and real transaction evidence','UNVERIFIED'),('CC-06','WorkItem objective; SCOPE-CLIN-02','Encounter read/write with linked vitals/allergy; degraded states preserve manual path','route/adapter contract; live state if claimed','UNVERIFIED'),('CC-07','WorkItem acceptance 7-8; protocol evidence tiers','regression/governance, no simulated evidence promotion; go-live gates retained','raw independent outputs and hash validation','UNVERIFIED')]
rows=[dict(requirement_id=i,source=s,invariant=v,evidence_level=l,status=t,positive_categories=['authorized same-scope normal workflow'],negative_categories=['invalid scope','missing prerequisite','dependency/audit failure','idempotent replay/changed payload'],closure_standard='Show production implementation and actual commands/raw output for invariant; no evaluator-only substitutes') for i,s,v,l,t in requirements]
(evidence/'fixed-matrix.json').write_text(json.dumps({'frozen_at':manifest['created_at'],'requirements':rows},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'snapshot':str(snap),'copied_files':len(entries),'candidate_sha':None}))
