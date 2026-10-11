from pathlib import Path
import json,subprocess,hashlib
r=Path('D:/chengxu/Clinic Management System')/'.agents/work-items/evidence/ACI-0362-test-site-publication';m=json.loads((r/'release-manifest.json').read_text());pre=json.loads((r/'preflight.json').read_text());h=next(x['data'] for x in pre if x['kind']=='host');a=next(x['data'] for x in pre if x['kind']=='application');payload={'manifest':m,'host':h,'app':a}
body=r'''import json,pathlib,subprocess,urllib.request,time,hashlib,os
H=lambda b:hashlib.sha256(b).hexdigest();name='clinic-os-production-clinical-integration-1';m=payload['manifest'];h=payload['host'];app=payload['app']
def run(args,input=None):
 p=subprocess.run(args,input=input,capture_output=True,timeout=120);assert p.returncode==0,'ROLLBACK_OPERATION_FAILED';return p.stdout
def inspect():return json.loads(run(['docker','inspect',name]))[0]
def metadata():
 js="""import pg from 'pg';const p=new pg.Pool({connectionString:process.env.DATABASE_URL});try{const a=await p.query(\"SELECT count(*)::int AS active FROM clinical_scribe_session WHERE status IN ('RECORDING','PAUSED')\");const b=await p.query(\"SELECT state,count(*)::int AS count FROM clinical_scribe_capture_run WHERE state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN') GROUP BY state\");const c=await p.query('SELECT name,checksum FROM integration_schema_migration ORDER BY name');console.log(JSON.stringify({active:a.rows[0].active,runs:b.rows,migrations:c.rows}));}finally{await p.end();}"""
 return json.loads(run(['docker','exec','-i',name,'node','--input-type=module','-'],js.encode()))
assert inspect()['Image']==m['image_id'],'RUNTIME_DRIFT_STOP';assert run(['readlink','-f','/opt/clinic-os/current']).decode().strip()==m['new_release'],'STATIC_DRIFT_STOP';a=metadata();assert a['active']==0,'ACTIVE_RECORDING_STOP';assert all(x['state']=='INTERRUPTED' for x in a['runs']),'ACTIVE_PROCESSING_STOP';assert a['migrations']==app['migrations'],'MIGRATION_DRIFT_STOP';assert H(pathlib.Path('/etc/clinic-os/clinical.env').read_bytes())==h['environment_sha256'];assert all(H(pathlib.Path(p).read_bytes())==s for p,s in h['config_hashes'].items());oldm=json.loads(pathlib.Path(h['current_static_release']+'/release-manifest.json').read_text());assert oldm['source_candidate'].startswith('84cee52b');assert all(H(pathlib.Path(h['current_static_release']+'/site/'+f['path']).read_bytes())==f['sha256'] for f in oldm['static_files']);run(['docker','image','inspect',h['image_id']]);run(['nginx','-t'])
if '--execute' not in __import__('sys').argv:print(json.dumps({'mode':'SAFE_PREFLIGHT_ONLY','active_recordings':0,'rollback_static':h['current_static_release'],'rollback_image':h['image_id']}));raise SystemExit(0)
run(['docker','compose','--env-file','/etc/clinic-os/clinical.env','-p',h['project'],'-f',h['config_files'][0],'up','-d','--no-deps','--force-recreate','integration']);assert inspect()['Image']==h['image_id']
for i in range(40):
 try:
  with urllib.request.urlopen('http://127.0.0.1:3001/health/ready',timeout=3) as response:
   if response.status==200:break
 except Exception:pass
 time.sleep(3)
else:raise AssertionError('OLD_BACKEND_NOT_READY')
assert metadata()['migrations']==app['migrations'];assert H(json.dumps(sorted(inspect()['Config']['Env'])).encode())==h['container_environment_sha256'];tmp=pathlib.Path('/opt/clinic-os/current.aci0362-guarded-rollback');assert not tmp.exists();tmp.symlink_to(h['current_static_release']);os.replace(tmp,'/opt/clinic-os/current');run(['nginx','-t']);print(json.dumps({'mode':'ROLLED_BACK','image_id':h['image_id'],'static_release':h['current_static_release'],'migration_ledger_unchanged':True}))
'''
script='import json\npayload=json.loads('+repr(json.dumps(payload,ensure_ascii=True))+')\n'+body;p=Path('C:/Temp/aci0362-rollback-guarded.py');assert not p.exists();p.write_text(script,encoding='utf-8');sha=hashlib.sha256(p.read_bytes()).hexdigest();ssh=['ssh','-i','C:/Users/陈雨/Downloads/manus.pem','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','root@82.156.85.60'];target=m['new_release']+'/rollback-guarded.py'
with p.open('rb') as inp:q=subprocess.run(ssh+['umask 077; test ! -e '+target+' && cat > '+target+' && chmod 700 '+target],stdin=inp,capture_output=True);assert q.returncode==0,'GUARDED_ROLLBACK_UPLOAD_FAILED'
q=subprocess.run(ssh+['python3',target],capture_output=True,timeout=90);assert q.returncode==0,'ROLLBACK_PREFLIGHT_FAILED '+q.stderr.decode()[-250:];check=json.loads(q.stdout);receipt={'script':target,'script_sha256':sha,'safe_preflight':check,'execution':'NOT_EXECUTED: current publication retained; use python3 script --execute after checking recording/processing is idle','legacy_rollback_sh':'retained operation history; prefer guarded script','old_release_retained':True,'old_image_retained':True,'rollback_rehearsed':False};(r/'rollback-guard.json').write_text(json.dumps(receipt,indent=2)+'\n');print('GUARDED_ROLLBACK_PREFLIGHT_PASS',sha)
