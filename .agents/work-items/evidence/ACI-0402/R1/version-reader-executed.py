import subprocess,json,re,hashlib
from datetime import datetime,timezone
container='clinic-os-production-operations-erpnext-backend-1'
image_id='sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54'
labels=['org.opencontainers.image.revision','org.opencontainers.image.version','org.opencontainers.image.source']
template='{'+','.join(json.dumps(k)+':{{json (index .Config.Labels '+json.dumps(k)+')}}' for k in labels)+'}'
p=subprocess.run(['docker','image','inspect','--format',template,image_id],capture_output=True,timeout=15)
r={'operation':'SELECTED_IMAGE_LABEL_AND_STATIC_APP_VERSION_READ','recorded_at_utc':datetime.now(timezone.utc).isoformat(),'expected_image_id':image_id,'selected_image_labels':json.loads(p.stdout) if p.returncode==0 else {'error':'IMAGE_LABEL_METADATA_READ_REFUSED'}}
inner="""from pathlib import Path
import json,re,hashlib,ast
apps=[]
for app in ['frappe','erpnext','healthcare']:
 p=Path('apps')/app/app/'__init__.py'
 if not p.is_file() or p.is_symlink():apps.append({'app':app,'error':'VERSION_SOURCE_MISSING_OR_SYMLINK'});continue
 b=p.read_bytes();match=[n.value.value for n in ast.walk(ast.parse(b)) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='__version__' for t in n.targets) and isinstance(n.value,ast.Constant) and isinstance(n.value.value,str)]
 apps.append({'app':app,'source_path':str(p),'raw_sha256':hashlib.sha256(b).hexdigest(),'declared_version':match[0] if len(match)==1 else None,'version_semantics':'STATIC_DECLARATION_NOT_GIT_OR_COMPLETE_RUNTIME_PROOF'})
p=Path('sites/apps.json');catalog={'present':p.is_file() and not p.is_symlink()}
if catalog['present']:
 b=p.read_bytes();v=json.loads(b);catalog['raw_sha256']=hashlib.sha256(b).hexdigest();catalog['apps']={app:{'version':v.get(app,{}).get('version'),'resolution':{k:v.get(app,{}).get('resolution',{}).get(k) for k in ['commit_hash','branch']}} for app in ['frappe','erpnext','healthcare']}
print(json.dumps({'apps':apps,'bench_apps_catalog':catalog}))
"""
p=subprocess.run(['docker','exec','-i',container,'python','-'],input=inner.encode(),capture_output=True,timeout=20)
r['static_app_metadata']=json.loads(p.stdout) if p.returncode==0 else {'error':'STATIC_APP_METADATA_READ_REFUSED'}
p=subprocess.run(['docker','container','inspect','--format','{"container_id":{{json .Id}},"image_id":{{json .Image}},"started_at":{{json .State.StartedAt}},"restart_count":{{json .RestartCount}},"status":{{json .State.Status}}}',container],capture_output=True,timeout=15)
r['container_at_version_read']=json.loads(p.stdout) if p.returncode==0 else {'error':'CONTAINER_METADATA_READ_REFUSED'}
r['finished_at_utc']=datetime.now(timezone.utc).isoformat();print(json.dumps(r))
