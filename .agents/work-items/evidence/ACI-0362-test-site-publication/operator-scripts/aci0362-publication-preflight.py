from pathlib import Path
import subprocess,json,hashlib,datetime
root=Path('D:/chengxu/Clinic Management System');folder=root/'.agents/work-items/evidence/ACI-0362-test-site-publication'
ssh=['ssh','-i','C:/Users/陈雨/Downloads/manus.pem','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','root@82.156.85.60']
script=r"""
import subprocess,json,hashlib,pathlib
H=lambda b:hashlib.sha256(b).hexdigest()
def run(a):
 p=subprocess.run(a,capture_output=True);assert p.returncode==0,'READ_FAILED';return p.stdout
name='clinic-os-production-clinical-integration-1';d=json.loads(run(['docker','inspect',name]))[0]
files=d['Config']['Labels']['com.docker.compose.project.config_files'].split(',');allowed=['/etc/clinic-os/production/','/opt/clinic-os/']
assert all(any(f.startswith(prefix) for prefix in allowed) for f in files)
configs={f:H(pathlib.Path(f).read_bytes()) for f in files};env=pathlib.Path('/etc/clinic-os/clinical.env');current=run(['readlink','-f','/opt/clinic-os/current']).decode().strip()
meta={'observed_at':run(['date','-u','+%FT%TZ']).decode().strip(),'container':name,'image_id':d['Image'],'revision':d['Config']['Labels'].get('org.opencontainers.image.revision'),'config_files':files,'config_hashes':configs,'environment_sha256':H(env.read_bytes()),'container_environment_sha256':H(json.dumps(sorted(d['Config']['Env'])).encode()),'nginx_sha256':H(pathlib.Path('/etc/nginx/nginx.conf').read_bytes()),'current_static_release':current,'current_symlink':pathlib.Path('/opt/clinic-os/current').readlink().as_posix(),'project':d['Config']['Labels']['com.docker.compose.project'],'working_dir':d['Config']['Labels']['com.docker.compose.project.working_dir'],'read_only_rootfs':d['HostConfig']['ReadonlyRootfs'],'mount_destinations':[x['Destination'] for x in d['Mounts']],'running':d['State']['Running'],'available_disk_bytes':__import__('shutil').disk_usage('/opt/clinic-os').free,'memory':run(['free','-m']).decode().splitlines()[:3]}
for f in files:
 for line in pathlib.Path(f).read_text().splitlines():
  if any(k in line for k in ['clinical-integration:','image:','container_name:','/app']): print(json.dumps({'kind':'compose_runtime_line','file':f,'line':line}))
print(json.dumps({'kind':'host','data':meta}))
js=r'''import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import pg from 'pg';let files={};const H=b=>crypto.createHash('sha256').update(b).digest('hex');function walk(p){for(const d of fs.readdirSync(p,{withFileTypes:true})){const q=path.join(p,d.name);if(d.isDirectory())walk(q);else files[path.relative('/app/dist',q).split(path.sep).join('/')]=H(fs.readFileSync(q));}}walk('/app/dist');const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});try{const sessions=await pool.query("SELECT count(*)::int AS active FROM clinical_scribe_session WHERE status IN ('RECORDING','PAUSED')");const runs=await pool.query("SELECT state,count(*)::int AS count FROM clinical_scribe_capture_run WHERE state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN') GROUP BY state");const migrations=await pool.query('SELECT name,checksum FROM integration_schema_migration ORDER BY name');console.log(JSON.stringify({active_recordings:sessions.rows[0].active,active_runs:runs.rows,migrations:migrations.rows,compiled_files:files}));}finally{await pool.end();}'''
print(json.dumps({'kind':'application','data':json.loads(run(['docker','exec','-i',name,'node','--input-type=module','-']) if False else '{}')})) if False else None
p=subprocess.run(['docker','exec','-i',name,'node','--input-type=module','-'],input=js.encode(),capture_output=True);assert p.returncode==0,'APP_METADATA_FAILED'
print(json.dumps({'kind':'application','data':json.loads(p.stdout)}))
run(['nginx','-t'])
"""
p=subprocess.run(ssh+['python3','-'],input=script.encode(),capture_output=True,timeout=90);assert p.returncode==0,'READ_PREFLIGHT_FAILED '+p.stderr.decode(errors='replace')[-200:];records=[json.loads(x) for x in p.stdout.splitlines()];(folder/'preflight.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
for r in records:
 d=r['data'] if 'data' in r else r
 if r['kind']=='application':print(json.dumps({k:(len(v) if k in ['compiled_files','migrations'] else v) for k,v in d.items()}))
 else: print(json.dumps(r,ensure_ascii=False))
