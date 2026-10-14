"""Read deployed Docker metadata and selected vendor files; no ERP/DB/Redis calls."""
import subprocess,json,hashlib,re,os
from datetime import datetime,timezone
CONTAINER='clinic-os-production-operations-erpnext-backend-1'
APPS=('frappe','erpnext','healthcare')
def sha(b):return hashlib.sha256(b).hexdigest()
def docker_fields(kind,target,fields):
    template='{'+','.join(json.dumps(key)+':{{json '+expr+'}}' for key,expr in fields.items())+'}'
    p=subprocess.run(['docker',kind,'inspect','--format',template,target],capture_output=True,timeout=15)
    if p.returncode:return {'error':'DOCKER_METADATA_READ_REFUSED','status':p.returncode}
    try:return json.loads(p.stdout)
    except Exception:return {'error':'DOCKER_METADATA_INVALID'}
def collect(paths):
    if not isinstance(paths,list) or len(paths)!=17 or len(set(paths))!=17 or any(not isinstance(p,str) or not re.fullmatch(r'apps/(frappe/frappe|erpnext/erpnext|healthcare/healthcare)/[a-z0-9_/.]+\.(py|json)',p) or '..' in p.split('/') for p in paths):raise ValueError('VENDOR_PATH_SCOPE_INVALID')
    fields={'container_id':'.Id','image_id':'.Image','configured_image_reference':'.Config.Image','status':'.State.Status','started_at':'.State.StartedAt','restart_count':'.RestartCount','working_dir':'.Config.WorkingDir'}
    before=docker_fields('container',CONTAINER,fields)
    result={'operation':'ERP_RUNTIME_SOURCE_READONLY_BINDING','recorded_at_utc':datetime.now(timezone.utc).isoformat(),'container_before':before,'ERP_HTTP_requests':0,'business_methods_database_redis_or_credentials_accessed':False}
    if before.get('error') or before.get('status')!='running':result['error']='BACKEND_RUNNING_METADATA_NOT_VERIFIED';return result
    image=docker_fields('image',before['image_id'],{'image_id':'.Id','repo_digests':'.RepoDigests','created_at':'.Created','architecture':'.Architecture','os':'.Os'})
    result['image']=image
    # No framework import, git lock refresh, DB query, cache export or credentials lookup.
    inner='''from pathlib import Path
import json,subprocess,hashlib,os
from datetime import datetime,timezone
paths=PATHS_LITERAL
def h(b):return hashlib.sha256(b).hexdigest()
def files():
 out=[]
 for path in paths:
  p=Path(path)
  if p.is_symlink() or not p.is_file():out.append({'path':path,'error':'SOURCE_MISSING_OR_SYMLINK'});continue
  try:out.append({'path':path,'raw_sha256':h(p.read_bytes())})
  except Exception:out.append({'path':path,'error':'SOURCE_READ_REFUSED'})
 return out
def git_state(app):
 directory=Path('apps')/app;r={'app':app,'git_metadata_present':(directory/'.git').exists()}
 if not r['git_metadata_present']:r['git_identity_status']='NO_REPOSITORY_METADATA_IN_CONTAINER';return r
 env={'PATH':os.defpath,'GIT_OPTIONAL_LOCKS':'0'};git=['git','-c','safe.directory='+str(directory.resolve()),'-C',str(directory)]
 def run(args):
  try:
   p=subprocess.run(git+args,capture_output=True,timeout=20,env=env)
   return p.stdout if p.returncode==0 else None
  except Exception:return None
 commit=run(['rev-parse','HEAD']);tree=run(['rev-parse','HEAD^{tree}']);status=run(['status','--porcelain=v1','--untracked-files=normal'])
 if commit is None or tree is None or status is None:r['git_identity_status']='GIT_READ_REFUSED_OR_UNAVAILABLE';return r
 rows=status.decode(errors='replace').splitlines();r.update(git_identity_status='OBSERVED',commit_sha=commit.decode().strip(),tree_sha=tree.decode().strip(),tracked_dirty_count=sum(not x.startswith('??') for x in rows),untracked_count=sum(x.startswith('??') for x in rows),working_tree_status_raw_sha256=h(status))
 return r
r={'working_directory':str(Path.cwd()),'recorded_at_utc':datetime.now(timezone.utc).isoformat(),'files_before':files(),'apps_before':[git_state(a) for a in ['frappe','erpnext','healthcare']]}
r['files_after']=files();r['apps_after']=[git_state(a) for a in ['frappe','erpnext','healthcare']];r['finished_at_utc']=datetime.now(timezone.utc).isoformat();print(json.dumps(r))
'''.replace('PATHS_LITERAL',repr(paths))
    p=subprocess.run(['docker','exec','-i',CONTAINER,'python','-'],input=inner.encode(),capture_output=True,timeout=120)
    if p.returncode:result['source_error']='CONTAINER_SOURCE_METADATA_READ_REFUSED'
    else:
        try:result['source']=json.loads(p.stdout)
        except Exception:result['source_error']='CONTAINER_SOURCE_METADATA_ENVELOPE_INVALID'
    result['container_after']=docker_fields('container',CONTAINER,fields)
    result['finished_at_utc']=datetime.now(timezone.utc).isoformat()
    return result
