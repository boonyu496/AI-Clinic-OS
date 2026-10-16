"""Explicit host operator adapter; no entry point, connection, or approval on import.

A separately reviewed, owner-approved binding is required by the authentication
executor. This adapter stages only its fixed private bundle and never retries.
"""
import base64,contextlib,hashlib,io,json,os,stat,subprocess,sys,time
import textwrap
from pathlib import Path
def sha(x):return hashlib.sha256(x).hexdigest()
def canonical(x):return json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def write_private(path,raw,uid=None):
 fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
 with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
 if uid is not None:os.chown(path,uid,uid)
 assert path.read_bytes()==raw
import re

BACKEND = 'clinic-os-production-operations-erpnext-backend-1'
STOPPED_OBSERVATIONS = frozenset({'aci0411_permission_6daf82c6a64443909ce6e7eb', 'aci0411_permission_4f3d6fc834021f7c0b1930c8'})
RUNTIME_FILES = ('worker_snapshot.py', 'r2/snapshot_evidence.py', 'r2/native_configuration.py',
                 'r6/job_contract.py', 'r6/archive_projection.py', 'r6/permission_projection.py',
                 'r6/native_permission_metadata.py', 'r6/permission_native_reader.py', 'r6/permission_execution.py',
                 'r6/native_authentication.py', 'r6/authenticated_observation.py')
PRIVATE_FILES = frozenset({'manifest.json', 'owner-approval.json', 'original-items.json', 'scope-source.json', 'reference-configuration.json'})
WITNESS_SHA256 = '2f1bd669ea1a575a9ff299415a6c93d63edc663585f957aaf907785440437a6c'

def _check_scope(config, payload):
    keys = {'source','parent','backend','expected_sources','expected_services','context','auth_sources',
            'manifest_sha256','approval_sha256','deadline','observation','original_witness'}
    if (set(config) != keys or set(payload) != {'source_files','private_files'}
            or config['backend'] != BACKEND or not isinstance(config['observation'],str)
            or not re.fullmatch(r'aci0411_permission_[a-f0-9]{24}',config['observation'])
            or config['observation'] in STOPPED_OBSERVATIONS
            or not isinstance(config['source'],str)
            or not re.fullmatch(r'/tmp/aci0411-auth-source-[a-f0-9]{40}',config['source'])
            or config['parent'] != '/tmp/aci0411-auth-evidence-'+config['observation']
            or set(config['expected_sources']) != set(RUNTIME_FILES)
            or set(payload['source_files']) != set(RUNTIME_FILES)
            or set(payload['private_files']) != PRIVATE_FILES
            or not isinstance(config['original_witness'],str)
            or sha(config['original_witness'].encode()) != WITNESS_SHA256):
        raise ValueError('EXACT_NEW_REVIEWED_OPERATOR_SCOPE_REQUIRED')

def run(CONFIG, PAYLOAD):
    record={'kind':'ACI0411_R6R11_SINGLE_RUNTIME_EXECUTION','phase':'PREPARATION','credential_read_attempted':False,'authentication_executor_dispatches':0,'automatic_retry':False,'history_read_authorized':False,'whole411_closed':False,'go_live':'GO_LIVE_WITHHELD'}

    source=Path(CONFIG['source']);parent=Path(CONFIG['parent']);host_record=None

    service_state=context=None

    def save_container_diagnostics(step,stdout,stderr,exit_code,timed_out):
     write_private(parent/('container-'+step+'.stdout'),stdout)
     write_private(parent/('container-'+step+'.stderr'),stderr)
     record.setdefault('container_steps',{})[step]={'exit_code':exit_code,'timed_out':timed_out,'stdout_sha256':sha(stdout),'stderr_sha256':sha(stderr),'stdout_bytes':len(stdout),'stderr_bytes':len(stderr)}

    def run_container(code,stdin=b'',uid='1000',timeout=30,step='readback'):
     if step not in ('staging','predispatch','readback'):raise ValueError('FIXED_OPERATOR_STEP_REQUIRED')
     code=textwrap.dedent(code)
     compile(code,'<operator-container-python-c>','exec')
     record['phase']='CONTAINER_'+step.upper()
     try:
      p=subprocess.run(['docker','exec','-i','--user',uid,CONFIG['backend'],'python3','-B','-c',code],input=stdin,capture_output=True,timeout=timeout)
     except subprocess.TimeoutExpired as exc:
      save_container_diagnostics(step,exc.stdout or b'',exc.stderr or b'',None,True)
      raise
     save_container_diagnostics(step,p.stdout,p.stderr,p.returncode,False)
     if p.returncode!=0:raise RuntimeError('CONTAINER_OPERATOR_STEP_FAILED')
     if p.stderr:raise RuntimeError('UNEXPECTED_CONTAINER_OPERATOR_STDERR')
     return json.loads(p.stdout)

    try:
     _check_scope(CONFIG,PAYLOAD)
     assert os.geteuid()==0 and time.time()<CONFIG['deadline']
     captured=io.StringIO()
     witness={}
     with contextlib.redirect_stdout(captured):exec(CONFIG['original_witness'],witness)
     service_state,context=witness['service_state'],witness['context']
     pre=json.loads(captured.getvalue());assert pre['services']==CONFIG['expected_services'] and pre['container_context']==CONFIG['context']
     record['prewitness']=pre
     assert set(PAYLOAD['source_files'])==set(CONFIG['expected_sources'])==set(RUNTIME_FILES)
     assert not source.exists() and not source.is_symlink() and not parent.exists() and not parent.is_symlink()
     source.mkdir(mode=0o700);parent.mkdir(mode=0o700);host_record=parent/'external-runtime-witness.json'
     for name,value in PAYLOAD['source_files'].items():
      raw=base64.b64decode(value,validate=True);assert sha(raw)==CONFIG['expected_sources'][name]
      path=source/name;path.parent.mkdir(mode=0o700,exist_ok=True)
      write_private(path,raw);os.chmod(path,0o444)
     for directory in sorted([p for p in source.rglob('*') if p.is_dir()],key=lambda p:len(p.parts),reverse=True):os.chmod(directory,0o555)
     os.chmod(source,0o555)
     for name,value in PAYLOAD['private_files'].items():write_private(parent/name,base64.b64decode(value,validate=True))
     assert sha((parent/'manifest.json').read_bytes())==CONFIG['manifest_sha256'] and sha((parent/'owner-approval.json').read_bytes())==CONFIG['approval_sha256']
     record['phase']='CONTAINER_PRIVATE_STAGING'
     stage=r"""
    import base64,hashlib,json,os,stat,sys
    from pathlib import Path
    try:
     value=json.loads(sys.stdin.buffer.read(8388609));config=value['config'];payload=value['payload']
     assert os.geteuid()==0
     source=Path(config['source']);parent=Path(config['parent']);assert not source.exists() and not source.is_symlink() and not parent.exists() and not parent.is_symlink()
     source.mkdir(mode=0o700);parent.mkdir(mode=0o700)
     def put(path,raw,uid,mode):
      fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
      with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
      os.chown(path,uid,uid);os.chmod(path,mode);assert path.read_bytes()==raw
     for name,encoded in payload['source_files'].items():
      raw=base64.b64decode(encoded,validate=True);assert hashlib.sha256(raw).hexdigest()==config['expected_sources'][name]
      path=source/name;path.parent.mkdir(mode=0o700,exist_ok=True);put(path,raw,0,0o444)
     for d in sorted([p for p in source.rglob('*') if p.is_dir()],key=lambda p:len(p.parts),reverse=True):os.chmod(d,0o555)
     os.chmod(source,0o555)
     for name,encoded in payload['private_files'].items():put(parent/name,base64.b64decode(encoded,validate=True),1000,0o600)
     os.chown(parent,1000,1000);os.chmod(parent,0o700)
     print(json.dumps({'source_files':len(payload['source_files']),'private_files':len(payload['private_files']),'parent_uid':parent.stat().st_uid,'parent_mode':oct(stat.S_IMODE(parent.stat().st_mode))}))
    except Exception as e:
     print(json.dumps({'status':'STAGING_FAILED_CLOSED','failure_type':type(e).__name__}));sys.exit(1)
    """
     record['container_staging']=run_container(stage,canonical({'config':CONFIG,'payload':PAYLOAD}),uid='0',step='staging')
     # Validate the real Linux UID1000 path and exact originals before reading password.
     check="import sys,json,os;from pathlib import Path;sys.path.insert(0,"+repr(str(source/'r6'))+");import authenticated_observation as a;parent=Path("+repr(str(parent))+");m=json.loads((parent/'manifest.json').read_bytes());approval=json.loads((parent/'owner-approval.json').read_bytes());a.validate(m,approval);a.verify_runtime(m);a.execution.original_inputs(*[(parent/n).read_bytes() for n in ['original-items.json','scope-source.json','reference-configuration.json']]);print(json.dumps({'uid':os.geteuid(),'runtime_and_control_and_original_inputs':'PASS'}))"
     record['predispatch_uid_and_controls']=run_container(check,step='predispatch')
     sys.path.insert(0,str(source/'r6'));import authenticated_observation as auth
     m=json.loads((parent/'manifest.json').read_bytes());approval=json.loads((parent/'owner-approval.json').read_bytes())
     auth.validate(m,approval)
     record['phase']='DECLARED_PASSWORD_READ';record['credential_read_attempted']=True
     password=auth.authorized_password(m,approval)
     record['credential_selected_through_reviewed_gate']=True
     command=['docker','exec','-i','--user','1000',CONFIG['backend'],'python3','-B',str(source/'r6/authenticated_observation.py'),'--manifest',str(parent/'manifest.json'),'--manifest-sha256',CONFIG['manifest_sha256'],'--approval',str(parent/'owner-approval.json'),'--approval-sha256',CONFIG['approval_sha256'],'--original-items',str(parent/'original-items.json'),'--scope-source',str(parent/'scope-source.json'),'--reference-configuration',str(parent/'reference-configuration.json')]
     record['phase']='ONE_AUTHENTICATION_EXECUTOR_DISPATCH';record['dispatch_argv_without_secrets']=command;record['authentication_executor_dispatches']=1;record['dispatch_started_epoch']=time.time()
     write_private(parent/'dispatch-started.json',canonical({k:record[k] for k in ['phase','authentication_executor_dispatches','dispatch_started_epoch','dispatch_argv_without_secrets']}))
     secret=canonical({'password':password});password=None
     try:
      p=subprocess.run(command,input=secret,capture_output=True,timeout=240)
     except subprocess.TimeoutExpired as exc:
      secret=None
      record['executor_timed_out']=True
      record['authentication_outcome']='UNKNOWN_AFTER_DISPATCH_NO_RETRY'
      write_private(parent/'executor.stdout',exc.stdout or b'')
      write_private(parent/'executor.stderr',exc.stderr or b'')
      raise
     secret=None
     write_private(parent/'executor.stdout',p.stdout);write_private(parent/'executor.stderr',p.stderr)
     record.update({'executor_exit_code':p.returncode,'executor_stdout_sha256':sha(p.stdout),'executor_stderr_sha256':sha(p.stderr),'dispatch_finished_epoch':time.time()})
     record['executor_summary']=json.loads(p.stdout)
     record['phase']='POSTWITNESS_AND_PRIVATE_RECEIPT_READBACK'
    except Exception as e:
     record['operator_failure_phase']=record['phase']
     record['operator_failure_type']=type(e).__name__;record['status']='FAILED_CLOSED_NO_RETRY'
    finally:
     password=None;secret=None
     try:
      after=service_state();c1=context();c2=context();after2=service_state()
      record['postwitness']={'services':after2,'container_context':c2,'services_equal_two_observations':after==after2,'context_equal_two_observations':c1==c2}
      record['host_services_match']=after==after2==CONFIG['expected_services'];record['container_context_match']=c1==c2==CONFIG['context']
      readback=r"""
    import hashlib,json,os,stat,sys
    from pathlib import Path
    config=json.loads(sys.stdin.buffer.read(65537));parent=Path(config['parent']);source=Path(config['source']);obs=config['observation'];assert os.geteuid()==1000
    result={'uid':1000,'source_metadata':{},'private_files':{},'receipt_retained_private':True}
    for name,h in config['expected_sources'].items():
     p=source/name;s=p.lstat();assert p.resolve()==p and stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o444 and hashlib.sha256(p.read_bytes()).hexdigest()==h
     result['source_metadata'][name]={'uid':s.st_uid,'mode':oct(stat.S_IMODE(s.st_mode)),'nlink':s.st_nlink,'sha256':h}
    for name in ['manifest.json','owner-approval.json','original-items.json','scope-source.json','reference-configuration.json','native-authentication/started.json','native-authentication/result.json','native-authentication/session.json',obs+'.guard.json',obs+'.guard-result.json',obs+'/started.json',obs+'/failed.json',obs+'/summary.json',obs+'/receipt.json']:
     p=parent/name
     if not p.exists():result['private_files'][name]={'exists':False};continue
     s=p.lstat();assert p.resolve()==p and stat.S_ISREG(s.st_mode) and s.st_uid==1000 and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600
     raw=p.read_bytes();assert len(raw)<=8388608
     result['private_files'][name]={'exists':True,'uid':s.st_uid,'mode':oct(stat.S_IMODE(s.st_mode)),'nlink':s.st_nlink,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
     if name=='native-authentication/result.json':result['authentication_result']=json.loads(raw)
     elif name==obs+'/failed.json':
      v=json.loads(raw);result['collector_failure']={'status':v.get('status'),'request_count':len(v.get('native_requests',[])),'requests':[{k:r.get(k) for k in ('method','status','response_bytes')} for r in v.get('native_requests',[])]}
     elif name==obs+'/summary.json':result['collector_summary']=json.loads(raw)
     elif name==obs+'.guard-result.json':result['guard_result']=json.loads(raw)
    base=Path('/home/frappe/frappe-bench/apps/frappe');result['auth_sources_match']={p:hashlib.sha256((base/p).read_bytes()).hexdigest() for p in config['auth_sources']}==config['auth_sources']
    print(json.dumps(result,sort_keys=True))
    """
      record['private_readback']=run_container(readback,canonical({k:CONFIG[k] for k in ['parent','source','observation','expected_sources','auth_sources']}))
      r=record['private_readback'];s=record.get('executor_summary',{})
      if record.get('authentication_outcome')=='UNKNOWN_AFTER_DISPATCH_NO_RETRY':
       record['status']='AUTHENTICATION_OUTCOME_UNKNOWN_NO_RETRY'
      elif s.get('status')=='SESSION_CLOSED_AWAITING_EXTERNAL_WITNESS_AND_INDEPENDENT_REVIEW' and record.get('executor_exit_code')==0 and record.get('executor_stderr_sha256')==sha(b'') and not record.get('executor_timed_out',False) and record['host_services_match'] and record['container_context_match'] and r['auth_sources_match']:
       receipt=r['private_files'][CONFIG['observation']+'/receipt.json'];assert receipt['sha256']==s['collector_private_receipt_sha256']
       assert r['authentication_result']==s and not r['private_files']['native-authentication/session.json']['exists']
       record['status']='EXECUTION_COMPLETE_AWAITING_INDEPENDENT_RUNTIME_REVIEW'
      else:record['status']='FAILED_CLOSED_NO_RETRY'
     except Exception as e:
      record['postwitness_failure_type']=type(e).__name__
      record['status']='AUTHENTICATION_OUTCOME_UNKNOWN_NO_RETRY' if record.get('authentication_outcome')=='UNKNOWN_AFTER_DISPATCH_NO_RETRY' else 'FAILED_CLOSED_OR_OUTCOME_UNRESOLVED_NO_RETRY'
     record['finished_at_epoch']=time.time()
     if host_record is not None:
      try:write_private(host_record,canonical(record));record['host_private_record_sha256']=sha(host_record.read_bytes())
      except Exception as e:
       record['host_record_failure_type']=type(e).__name__
       record['status']='AUDIT_READBACK_FAILED_AUTHENTICATION_UNKNOWN_NO_RETRY' if record.get('authentication_outcome')=='UNKNOWN_AFTER_DISPATCH_NO_RETRY' else 'AUDIT_READBACK_FAILED_NO_RETRY'
     return record
