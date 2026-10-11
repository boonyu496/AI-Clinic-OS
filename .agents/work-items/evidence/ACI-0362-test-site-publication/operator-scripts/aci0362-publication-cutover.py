from pathlib import Path
import json,subprocess,hashlib,datetime,urllib.request
root=Path('D:/chengxu/Clinic Management System');folder=root/'.agents/work-items/evidence/ACI-0362-test-site-publication';H=lambda b:hashlib.sha256(b).hexdigest();ssh=['ssh','-i','C:/Users/陈雨/Downloads/manus.pem','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','root@82.156.85.60']
manifest=json.loads((folder/'release-manifest.json').read_text());pre=json.loads((folder/'preflight.json').read_text());host=next(x['data'] for x in pre if x['kind']=='host');app=next(x['data'] for x in pre if x['kind']=='application');payload={'manifest':manifest,'host':host,'app':app,'manifest_text':(folder/'release-manifest.json').read_text()}
script=r'''
import pathlib,subprocess,json,hashlib,tarfile,time,urllib.request,datetime,os
H=lambda b:hashlib.sha256(b).hexdigest();m=payload['manifest'];before=payload['host'];release=pathlib.Path(m['new_release']);override=pathlib.Path(m['new_override']);name='clinic-os-production-clinical-integration-1';base=['docker','compose','--env-file','/etc/clinic-os/clinical.env','-p',before['project'],'-f',before['config_files'][0]];new=base+['-f',str(override)];journal={'operation':'ACI0362-AD377A6C-FRONTEND-BACKEND-TEST-PUBLICATION','candidate_sha':m['candidate_sha'],'started_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'stage':'PREPARED','old_image':before['image_id'],'new_image':m['image_id'],'old_release':before['current_static_release'],'new_release':str(release),'go_live':'WITHHELD'}
def run(args,input=None,timeout=120):
 p=subprocess.run(args,input=input,capture_output=True,timeout=timeout);assert p.returncode==0,'OPERATION_FAILED '+args[0];return p.stdout
def inspect():return json.loads(run(['docker','inspect',name]))[0]
def config(args):return json.loads(run(args+['config','--format','json']))
def save(stage):journal['stage']=stage;journal['updated_at']=datetime.datetime.now(datetime.timezone.utc).isoformat();(release/'publication-journal.json').write_text(json.dumps(journal,indent=2)+'\n');os.chmod(release/'publication-journal.json',0o644)
def metadata():
 js="""import pg from 'pg';const p=new pg.Pool({connectionString:process.env.DATABASE_URL});try{const a=await p.query(\"SELECT count(*)::int AS active FROM clinical_scribe_session WHERE status IN ('RECORDING','PAUSED')\");const b=await p.query(\"SELECT state,count(*)::int AS count FROM clinical_scribe_capture_run WHERE state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN') GROUP BY state\");const c=await p.query('SELECT name,checksum FROM integration_schema_migration ORDER BY name');console.log(JSON.stringify({active_recordings:a.rows[0].active,active_runs:b.rows,migrations:c.rows}));}finally{await p.end();}"""
 return json.loads(run(['docker','exec','-i',name,'node','--input-type=module','-'],js.encode()))
def healthy():
 for i in range(40):
  try:
   with urllib.request.urlopen('http://127.0.0.1:3001/health/ready',timeout=3) as r:
    if r.status==200:return
  except Exception:pass
  time.sleep(3)
 raise AssertionError('READINESS_TIMEOUT')
def current():return run(['readlink','-f','/opt/clinic-os/current']).decode().strip()
def switch(target,suffix):
 temp=pathlib.Path('/opt/clinic-os/current.'+suffix);assert not temp.exists();temp.symlink_to(target);os.replace(temp,'/opt/clinic-os/current')
assert current()==before['current_static_release'];d=inspect();assert d['Image']==before['image_id'];assert H(pathlib.Path('/etc/clinic-os/clinical.env').read_bytes())==before['environment_sha256'];assert all(H(pathlib.Path(f).read_bytes())==h for f,h in before['config_hashes'].items());assert H(pathlib.Path('/etc/nginx/nginx.conf').read_bytes())==before['nginx_sha256'];run(['nginx','-t']);mdata=metadata();assert mdata['active_recordings']==0,'ACTIVE_RECORDING_STOP';assert all(x['state']=='INTERRUPTED' for x in mdata['active_runs']),'ACTIVE_PROCESSING_STOP';assert mdata['migrations']==payload['app']['migrations'];assert not release.exists() and not override.exists();archive=pathlib.Path('/tmp/aci0362-ad377a6c-static.tar.gz');assert H(archive.read_bytes())==m['static_package_sha256'];oldconfig=config(base)
oldcontainers={x['Id']:x['State']['StartedAt'] for x in json.loads(run(['docker','inspect']+run(['docker','ps','-q']).decode().split())) if x['Name'].lstrip('/')!=name};journal['other_containers_before']=oldcontainers
release.mkdir(mode=0o755)
with tarfile.open(archive) as t:
 assert all(not pathlib.PurePosixPath(x.name).is_absolute() and '..' not in pathlib.PurePosixPath(x.name).parts and not x.issym() and not x.islnk() for x in t.getmembers());t.extractall(release)
for p in release.rglob('*'):os.chmod(p,0o755 if p.is_dir() else 0o644)
for f,h in m['static_files'].items():assert H((release/'site'/f).read_bytes())==h
(release/'release-manifest.json').write_text(payload['manifest_text']);os.chmod(release/'release-manifest.json',0o644)
override.write_text(json.dumps({'services':{'integration':{'image':m['image_id'],'pull_policy':'never'}}},indent=2)+'\n');os.chmod(override,0o644)
newconfig=config(new);expected=json.loads(json.dumps(oldconfig));expected['services']['integration']['image']=m['image_id'];assert newconfig==expected,'CONFIG_SEMANTIC_DRIFT';journal['override_sha256']=H(override.read_bytes());journal['manifest_sha256']=H(payload['manifest_text'].encode());journal['preflight']=mdata
rollback=['#!/bin/sh','set -eu','cd /etc/clinic-os/production','docker compose --env-file /etc/clinic-os/clinical.env -p '+before['project']+' -f '+before['config_files'][0]+' up -d --no-deps --force-recreate integration','ln -s '+before['current_static_release']+' /opt/clinic-os/current.aci0362-rollback','mv -Tf /opt/clinic-os/current.aci0362-rollback /opt/clinic-os/current','nginx -t'];(release/'rollback.sh').write_text('\n'.join(rollback)+'\n');os.chmod(release/'rollback.sh',0o700);save('PREPARED_HASH_VERIFIED')
try:
 run(new+['up','-d','--no-deps','--force-recreate','integration']);save('BACKEND_SWITCHED');healthy();d=inspect();assert d['Image']==m['image_id'];assert d['Config']['Labels']['org.opencontainers.image.revision']==m['candidate_sha'];assert H(json.dumps(sorted(d['Config']['Env'])).encode())==before['container_environment_sha256'],'ENVIRONMENT_DRIFT'
 js="""import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';const H=b=>crypto.createHash('sha256').update(b).digest('hex');let files={};function walk(p){for(const d of fs.readdirSync(p,{withFileTypes:true})){let q=path.join(p,d.name);if(d.isDirectory())walk(q);else files[path.relative('/app/dist',q)]=H(fs.readFileSync(q));}}walk('/app/dist');let migrations={};for(const n of fs.readdirSync('/app/migrations').filter(x=>x.endsWith('.sql')))migrations[n]=H(fs.readFileSync('/app/migrations/'+n));console.log(JSON.stringify({files,migrations}));"""
 hashes=json.loads(run(['docker','exec','-i',name,'node','--input-type=module','-'],js.encode()));assert hashes['files']==m['compiled_files'];assert hashes['migrations']==m['migrations'];post=metadata();assert post['migrations']==mdata['migrations'],'MIGRATION_LEDGER_CHANGED';assert H(pathlib.Path('/etc/clinic-os/clinical.env').read_bytes())==before['environment_sha256'];assert H(pathlib.Path('/etc/nginx/nginx.conf').read_bytes())==before['nginx_sha256'];others={x['Id']:x['State']['StartedAt'] for x in json.loads(run(['docker','inspect']+run(['docker','ps','-q']).decode().split())) if x['Name'].lstrip('/')!=name};assert others==oldcontainers,'UNRELATED_CONTAINERS_CHANGED';save('BACKEND_HEALTHY_BYTES_ENV_MIGRATIONS_VERIFIED');assert current()==before['current_static_release'];switch(str(release),'aci0362-ad377a6c');run(['nginx','-t']);journal['postflight']=post;journal['runtime']={'image_id':d['Image'],'revision':d['Config']['Labels']['org.opencontainers.image.revision'],'container_id':d['Id'],'config_files':d['Config']['Labels']['com.docker.compose.project.config_files'],'compiled_files_verified':len(hashes['files']),'runtime_migrations_verified':len(hashes['migrations']),'environment_unchanged':True,'other_containers_unchanged':True,'current_release':current()};save('FRONTEND_BACKEND_SWITCHED_REMOTE_VERIFIED');print(json.dumps(journal))
except Exception as e:
 journal['failure_code']=str(e)[:120];save('FAILURE_ROLLBACK_REQUIRED')
 if current()==str(release):switch(before['current_static_release'],'aci0362-auto-rollback')
 run(base+['up','-d','--no-deps','--force-recreate','integration']);healthy();assert inspect()['Image']==before['image_id'];assert current()==before['current_static_release'];save('ROLLED_BACK_VERIFIED');print(json.dumps(journal));raise
'''
full=('payload=json.loads('+repr(json.dumps(payload,ensure_ascii=True))+')\n').encode()+script.encode()
# Add json import before payload decoding.
full=b'import json\n'+full
p=subprocess.run(ssh+['python3','-'],input=full,capture_output=True,timeout=360)
if p.stdout:
 try:r=json.loads(p.stdout);(folder/'cutover-journal.json').write_text(json.dumps(r,indent=2)+'\n')
 except Exception:(folder/'cutover-parse-failure.txt').write_text('REMOTE_RESULT_NOT_JSON\n')
assert p.returncode==0,'CUTOVER_FAILED '+p.stderr.decode(errors='replace')[-500:]
print('REMOTE_CUTOVER_VERIFIED',r['runtime']['image_id'],'COMPILED',r['runtime']['compiled_files_verified'],'MIGRATIONS',r['runtime']['runtime_migrations_verified'])
checks=[]
for path,expected in manifest['static_files'].items():
 request=urllib.request.Request('https://clinic.boonai.cn/'+path+'?aci0362=ad377a6c',headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'})
 with urllib.request.urlopen(request,timeout=40) as response:body=response.read();assert response.status==200 and H(body)==expected,path;checks.append({'path':path,'status':response.status,'sha256':H(body),'bytes':len(body)})
for path in ['', 'scribe-capture']:
 request=urllib.request.Request('https://clinic.boonai.cn/'+path+'?aci0362=ad377a6c',headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'})
 with urllib.request.urlopen(request,timeout=30) as response:body=response.read();assert response.status==200 and H(body)==manifest['static_files']['index.html'];checks.append({'path':'/'+path,'status':response.status,'sha256':H(body),'cache_control':response.headers.get('Cache-Control')})
for path in ['api/health/live','api/health/ready']:
 with urllib.request.urlopen('https://clinic.boonai.cn/'+path,timeout=20) as response:body=response.read();assert response.status==200;checks.append({'path':'/'+path,'status':response.status,'response_sha256':H(body)})
receipt={'candidate_sha':manifest['candidate_sha'],'image_id':manifest['image_id'],'remote_journal_sha256':H((folder/'cutover-journal.json').read_bytes()),'public_checks':checks,'verified_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'rollback_retained':True,'source_compiled_exact':True,'migration_ledger_unchanged':True,'real_recording_model_quality':'PENDING_OWNER','production_gate':'GO_LIVE_WITHHELD'};(folder/'verification.json').write_text(json.dumps(receipt,indent=2)+'\n');print('PUBLIC_BYTES_HEALTH_VERIFIED',len(checks),'CHECKS')
