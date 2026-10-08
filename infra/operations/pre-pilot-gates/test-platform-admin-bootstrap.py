#!/usr/bin/env python3
"""Implementation checks: real PostgreSQL + TLS/JWKS/signatures, simulated container restarts. Synthetic only."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import yaml

parser = argparse.ArgumentParser()
parser.add_argument('--workspace', required=True)
parser.add_argument('--postgres-root', required=True)
args = parser.parse_args()
workspace = Path(args.workspace)
pg_root = Path(args.postgres_root)
pg_bin = pg_root/'runtime/usr/lib/postgresql/16/bin'
socket = pg_root/'socket'
env_pg = os.environ.copy()
env_pg['LD_LIBRARY_PATH'] = str(pg_root/'runtime/usr/lib/x86_64-linux-gnu')
base = Path(tempfile.mkdtemp(prefix='clinic-bootstrap-integration-'))
base.chmod(0o700)
results = []
provider = None
databases = []
uid = '00000000-0000-4000-8000-000000000001'

def sql(database, statement):
    return subprocess.run([str(pg_bin/'psql'), '-X', '-qAt', '-h', str(socket), '-p', '55438', '-U', 'clinic_int', '-d', database, '-v', 'ON_ERROR_STOP=1'], input=statement, env=env_pg, capture_output=True, text=True, check=True).stdout.strip()

try:
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(base/'tls.key'),'-out',str(base/'tls.pem'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'], check=True, capture_output=True)
    fixture = base/'provider.mjs'
    fixture.write_text('''import https from 'node:https';
import {readFileSync,writeFileSync} from 'node:fs';
import {generateKeyPairSync,createSign} from 'node:crypto';
const dir=process.argv[2], pair=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...pair.publicKey.export({format:'jwk'}),kid:'synthetic-bootstrap',use:'sig'};
let issuer;
const server=https.createServer({key:readFileSync(dir+'/tls.key'),cert:readFileSync(dir+'/tls.pem')},(req,res)=>{
 res.setHeader('content-type','application/json');
 res.end(JSON.stringify(req.url.includes('openid-configuration')?{issuer,jwks_uri:issuer+'/keys'}:{keys:[jwk]}));
});
server.listen(0,'127.0.0.1',()=>{
 issuer='https://127.0.0.1:'+server.address().port+'/dex';
 const claims={iss:issuer,aud:'ai-clinic-doctor-web',sub:'opaque-bootstrap-sub',email:'admin@example.test',email_verified:true,exp:Date.now()/1000+3600};
 const sign=o=>{let input=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid})).toString('base64url')+'.'+Buffer.from(JSON.stringify(o)).toString('base64url');return input+'.'+createSign('sha256').update(input).sign(pair.privateKey).toString('base64url');};
 const tokens={valid:sign(claims),issuer:sign({...claims,iss:'https://other.example.test'}),audience:sign({...claims,aud:'wrong-client'}),expired:sign({...claims,exp:1}),email:sign({...claims,email:'other@example.test'}),unsigned:JSON.stringify(claims)};
 writeFileSync(dir+'/provider.json',JSON.stringify({issuer,tokens}),{mode:0o600});
});
''')
    provider = subprocess.Popen(['node',str(fixture),str(base)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        if (base/'provider.json').exists():break
        if provider.poll() is not None:raise RuntimeError('TLS fixture did not start')
        time.sleep(0.05)
    info = json.loads((base/'provider.json').read_text())

    def setup(name, seed='', fault='ok', token='valid', collision=None):
        directory = base/name; directory.mkdir(); (directory/'bin').mkdir()
        database = 'bootstrap_' + str(len(databases)); databases.append(database)
        sql('postgres', 'CREATE DATABASE '+database+';')
        for migration in ['0007_create_authentication_audit_event.sql','0019_create_staff_identity_lifecycle.sql','0038_platform_tenant_clinic_lifecycle.sql']:
            sql(database, (workspace/'services/integration/migrations'/migration).read_text())
        if seed:sql(database, seed)
        if fault in ('audit-fail','restore-fail','restore-content-mismatch'):
            sql(database,"CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit write failure'; END $$; CREATE TRIGGER reject_audit BEFORE INSERT ON authentication_audit_event FOR EACH ROW EXECUTE FUNCTION reject_audit();")
        dex = directory/'dex.yaml'
        config = {'issuer':info['issuer'],'enablePasswordDB':True,'staticClients':[{'id':'ai-clinic-doctor-web','public':True}]}
        if collision:config['staticPasswords']=[collision]
        dex.write_text(yaml.safe_dump(config));(directory/'live').write_bytes(dex.read_bytes())
        creds = directory/'creds';creds.write_text('SYNTHETIC_OLD');creds.chmod(0o600)
        (directory/'clinical.env').write_text('PROD_INTEGRATION_USER=clinic_int\nPROD_INTEGRATION_DB='+database+'\n')
        (directory/'compose.yml').write_text(yaml.safe_dump({'services':{'dex':{'volumes':[str(dex)+':/etc/dex/config.yaml:ro']}}}))
        token_file = directory/'identity.token'
        token_file.write_text(info['tokens'][token]);token_file.chmod(0o600)
        docker = directory/'bin/docker'
        docker.write_text('''#!/usr/bin/env python3
import os,sys,subprocess,pathlib,signal,time
a=sys.argv[1:];d=pathlib.Path(os.environ['FIXTURE_DIRECTORY']);fault=os.environ['FIXTURE_FAULT']
with (d/'calls').open('a') as f:f.write(a[0]+'\\n')
if 'compose'==a[0]:
 if 'ps' in a:print('synthetic-container');sys.exit(0)
 if 'stop' in a:sys.exit(0)
 count=int((d/'count').read_text())+1 if (d/'count').exists() else 1;(d/'count').write_text(str(count))
 if fault=='restore-fail' and count>1:sys.exit(77)
 if not (fault=='restore-content-mismatch' and count>1):
  (d/'live').write_bytes(pathlib.Path(os.environ['DEX_FILE']).read_bytes())
 if fault=='reload-content-mismatch' and count==1:(d/'live').write_text('wrong-runtime-config')
 if fault=='concurrency' and count==1:time.sleep(2)
 if fault=='signal-reload' and count==1:os.kill(os.getppid(),signal.SIGTERM)
 sys.exit(0)
if a[0]=='cp':
 pathlib.Path(a[2]).write_bytes((d/'live').read_bytes());sys.exit(0)
if a[0]=='exec':
 text=sys.stdin.read();transaction=text.startswith('BEGIN;')
 if 'FROM authentication_audit_event' in text and fault=='lost-unqueryable':sys.exit(2)
 with (d/'queries').open('a') as f:f.write('WRITE\\n' if transaction else 'READ\\n')
 args=a[a.index('psql')+1:]
 result=subprocess.run([os.environ['FIXTURE_PSQL'],'-h',os.environ['FIXTURE_SOCKET'],'-p','55438',*args],input=text,text=True,capture_output=True)
 sys.stdout.write(result.stdout);sys.stderr.write(result.stderr)
 if transaction and result.returncode==0 and fault in ('lost-commit','lost-unqueryable'):sys.exit(2)
 sys.exit(result.returncode)
sys.exit(1)
''');docker.chmod(0o700)
        env = env_pg.copy()
        env.update(PATH=str(directory/'bin')+':'+env['PATH'],ROOT=str(directory),DEX_FILE=str(dex),CREDS_OUTPUT=str(creds),COMPOSE_FILE=str(directory/'compose.yml'),ENV_FILE=str(directory/'clinical.env'),STATE_DIRECTORY=str(directory/'state'),OIDC_ISSUER=info['issuer'],PLATFORM_ADMIN_SUBJECT='opaque-bootstrap-sub',PLATFORM_ADMIN_EMAIL='admin@example.test',PLATFORM_ADMIN_ID_TOKEN_FILE=str(token_file),PLATFORM_ADMIN_PASSWORD='SYNTHETIC_NEW',PROD_INTEGRATION_DB=database,PROD_INTEGRATION_USER='clinic_int',NODE_EXTRA_CA_CERTS=str(base/'tls.pem'),FIXTURE_DIRECTORY=str(directory),FIXTURE_PSQL=str(pg_bin/'psql'),FIXTURE_SOCKET=str(socket),FIXTURE_FAULT=fault)
        for key in ['PLATFORM_ADMIN_IDENTITY_PROOF','PLATFORM_ADMIN_SUBJECT_VERIFIED','BOOTSTRAP_OPERATION_ID','CONFIG_ONLY']:
            env.pop(key,None)
        return directory, database, env

    script = workspace/'infra/docker/production/provision-platform-admin.sh'
    def snapshot(database):
        return sql(database, "SELECT md5(COALESCE(string_agg(payload, chr(10) ORDER BY payload), '')) FROM (" + " UNION ALL ".join("SELECT row_to_json(t)::text AS payload FROM "+table+" t" for table in ["identity_user","identity_clinic_membership","identity_role_assignment","identity_qualification_projection","staff_session"]) + ") q;")

    def execute(case, expected, mutate=None, rerun=None):
        directory,database,env = case
        if mutate:env.update(mutate)
        before = (directory/'dex.yaml').read_bytes()
        rows_before = snapshot(database)
        r = subprocess.run(['bash',str(script)], env=env, capture_output=True,text=True,timeout=45)
        state = json.loads((directory/'state/operation.json').read_text()) if (directory/'state/operation.json').exists() else None
        queries = (directory/'queries').read_text().splitlines() if (directory/'queries').exists() else []
        z={'case':directory.name,'expected':expected,'exit':r.returncode,'stage':state['stage'] if state else None,'identityRows':int(sql(database,'SELECT count(*) FROM identity_user;')),'auditRows':int(sql(database,'SELECT count(*) FROM authentication_audit_event;')),'writeQueries':queries.count('WRITE'),'dexRestored':(directory/'dex.yaml').read_bytes()==before,'oldCredsPreserved':(directory/'creds').read_text()=='SYNTHETIC_OLD','liveDiskEqual':(directory/'live').read_bytes()==(directory/'dex.yaml').read_bytes(),'backupCount':len(list((directory/'state').glob('*.backup'))),'existingRowsUnchanged':snapshot(database)==rows_before,'secretLogged':'SYNTHETIC_NEW' in r.stdout+r.stderr,'diagnostics':[line for line in (r.stdout+r.stderr).splitlines() if any(code in line for code in ['ERROR','COMMITTED','OUTCOME_UNKNOWN','ROLLED_BACK','ALREADY'])]}
        if expected=='committed':passed=r.returncode==0 and z['stage']=='COMMITTED' and z['auditRows']==1 and z['identityRows']==1
        elif expected=='rollback':passed=r.returncode!=0 and z['stage']=='ROLLED_BACK' and z['auditRows']==0 and z['dexRestored'] and z['oldCredsPreserved'] and z['liveDiskEqual']
        elif expected=='unknown':passed=r.returncode!=0 and z['stage']=='OUTCOME_UNKNOWN' and z['auditRows']==1 and not z['oldCredsPreserved'] and z['backupCount']==2
        elif expected=='recovery':passed=r.returncode!=0 and z['stage']=='NEEDS_RECOVERY' and z['backupCount']==2 and not z['liveDiskEqual']
        elif expected=='reject':passed=r.returncode!=0 and state is None and z['writeQueries']==0 and z['auditRows']==0 and z['dexRestored'] and z['oldCredsPreserved']
        else:raise ValueError(expected)
        if rerun:
            first_id=state['operation_id'];first_bytes=(directory/'creds').read_bytes()
            env.update(rerun)
            r2=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=30)
            state2=json.loads((directory/'state/operation.json').read_text())
            z.update(replayExit=r2.returncode,replayStage=state2['stage'],sameOperation=state2['operation_id']==first_id,sameCreds=(directory/'creds').read_bytes()==first_bytes,totalWrites=(directory/'queries').read_text().splitlines().count('WRITE'))
            passed=passed and r2.returncode==0 and z['sameOperation'] and z['sameCreds'] and z['totalWrites']==1
        z['pass']=passed and not z['secretLogged'] and (expected not in ('rollback','reject','recovery') or z['existingRowsUnchanged']);results.append(z)
        return directory,database,env,z

    execute(setup('normal-and-idempotent'), 'committed', rerun={'FIXTURE_FAULT':'ok'})
    execute(setup('audit-atomic-rollback',fault='audit-fail'), 'rollback')
    execute(setup('lost-commit-confirmed',fault='lost-commit'), 'committed', rerun={'FIXTURE_FAULT':'ok'})
    execute(setup('lost-commit-unqueryable',fault='lost-unqueryable'), 'unknown', rerun={'FIXTURE_FAULT':'ok'})
    directory,database,env,z=execute(setup('restore-failure',fault='restore-fail'), 'recovery')
    original=json.loads((directory/'state/operation.json').read_text())['operation_id']
    env['FIXTURE_FAULT']='ok'
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=30)
    restored=json.loads((directory/'state/operation.json').read_text())
    z.update(recoveryRetryExit=r.returncode,recoveryRetryStage=restored['stage'],recoverySameOperation=restored['operation_id']==original,recoveryLiveDiskEqual=(directory/'live').read_bytes()==(directory/'dex.yaml').read_bytes())
    z['pass']=z['pass'] and r.returncode!=0 and restored['stage']=='ROLLED_BACK' and z['recoverySameOperation'] and z['recoveryLiveDiskEqual']
    sql(database,'DROP TRIGGER reject_audit ON authentication_audit_event;')
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=30)
    retried=json.loads((directory/'state/operation.json').read_text())
    z.update(finalRetryExit=r.returncode,finalRetryStage=retried['stage'],finalSameOperation=retried['operation_id']==original,finalAuditRows=int(sql(database,'SELECT count(*) FROM authentication_audit_event;')))
    z['pass']=z['pass'] and r.returncode==0 and z['finalSameOperation'] and retried['stage']=='COMMITTED' and z['finalAuditRows']==1
    execute(setup('signal-during-reload',fault='signal-reload'), 'rollback')
    execute(setup('successful-restart-wrong-mounted-bytes',fault='reload-content-mismatch'), 'rollback')
    execute(setup('successful-restore-wrong-mounted-bytes',fault='restore-content-mismatch'), 'recovery')
    user = "INSERT INTO identity_user(id,issuer,subject,status) VALUES ('"+uid+"','"+info['issuer']+"','opaque-bootstrap-sub','ACTIVE');"
    membership = "INSERT INTO identity_clinic_membership(id,user_id,tenant_id,clinic_id,status,effective_from) VALUES ('00000000-0000-4000-8000-000000000002','"+uid+"','GLOBAL','GLOBAL','ACTIVE',"
    execute(setup('future-membership',seed=user+membership+"CURRENT_TIMESTAMP+INTERVAL '1 day');"), 'rollback')
    role = "INSERT INTO identity_role_assignment(id,membership_id,tenant_id,clinic_id,role,status,effective_from) VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','GLOBAL','GLOBAL',"
    execute(setup('future-platform-role',seed=user+membership+"CURRENT_TIMESTAMP-INTERVAL '1 day');"+role+"'PLATFORM_ADMIN','ACTIVE',CURRENT_TIMESTAMP+INTERVAL '1 day');"), 'rollback')
    execute(setup('existing-clinical-nurse',seed=user+membership+"CURRENT_TIMESTAMP-INTERVAL '1 day');"+role+"'NURSE','ACTIVE',CURRENT_TIMESTAMP-INTERVAL '1 day');"), 'rollback')
    session="INSERT INTO staff_session(id,tenant_id,clinic_id,subject_id,identity_session_hash,expires_at) VALUES ('10000000-0000-4000-8000-000000000001','GLOBAL','GLOBAL','"+uid+"',repeat('a',64),CURRENT_TIMESTAMP+INTERVAL '1 hour');"
    execute(setup('existing-identity-session-not-rotated',seed=user+session), 'rollback')
    for status in ['SUSPENDED','DEACTIVATED']:
        execute(setup('existing-'+status.lower(),seed=user.replace("'ACTIVE'", "'"+status+"'")), 'rollback')
    directory,database,env=setup('concurrent-bootstrap',fault='concurrency')
    first=subprocess.Popen(['bash',str(script)],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    for _ in range(200):
        if (directory/'count').exists():break
        time.sleep(0.05)
    second=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=30)
    out,err=first.communicate(timeout=30)
    state=json.loads((directory/'state/operation.json').read_text())
    queries=(directory/'queries').read_text().splitlines()
    results.append({'case':'concurrent-bootstrap','firstExit':first.returncode,'secondExit':second.returncode,'secondBusy':'BOOTSTRAP_BUSY' in second.stderr,'writeQueries':queries.count('WRITE'),'auditRows':int(sql(database,'SELECT count(*) FROM authentication_audit_event;')),'stage':state['stage'],'pass':first.returncode==0 and second.returncode!=0 and 'BOOTSTRAP_BUSY' in second.stderr and queries.count('WRITE')==1 and state['stage']=='COMMITTED'})
    directory,database,env,z=execute(setup('unknown-original-key-protected',fault='lost-unqueryable'),'unknown')
    original=(directory/'state/operation.json').read_bytes();credential=(directory/'creds').read_bytes()
    env['BOOTSTRAP_OPERATION_ID']='20000000-0000-4000-8000-000000000001'
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=30)
    z.update(keyChangeExit=r.returncode,originalJournalPreserved=(directory/'state/operation.json').read_bytes()==original,originalCredsPreserved=(directory/'creds').read_bytes()==credential,noSecondWrite=(directory/'queries').read_text().splitlines().count('WRITE')==1)
    z['pass']=z['pass'] and r.returncode!=0 and z['originalJournalPreserved'] and z['originalCredsPreserved'] and z['noSecondWrite']
    for token in ['issuer','audience','expired','email','unsigned']:
        execute(setup('proof-'+token,token=token), 'reject')
    case=setup('fault-marker-no-identity-authority')
    case[2].pop('PLATFORM_ADMIN_ID_TOKEN_FILE')
    execute(case,'reject',mutate={'TEST_STAGE':'timeout','PLATFORM_ADMIN_SUBJECT':'synthetic-platform-admin-forged','PLATFORM_ADMIN_SUBJECT_VERIFIED':'true'})
    case=setup('forged-commit-marker-real-audit-failure',fault='audit-fail')
    for name in ['private-commit','committed','review-commit']:
        (case[0]/name).write_text('forged')
    execute(case,'rollback',mutate={'TEST_STAGE':'timeout','AUDIT_COMMITTED':'true','REVIEW_COMMITTED':'true','PROBE_COMMITTED':'true'})
    case=setup('token-file-public-permissions')
    (case[0]/'identity.token').chmod(0o644)
    execute(case,'reject')
    case=setup('token-file-symbolic-link')
    token_path=case[0]/'identity.token'
    token_path.rename(case[0]/'token.original')
    token_path.symlink_to(case[0]/'token.original')
    execute(case,'reject')
    for collision in [dict(email='admin@example.test',userID='different-id',hash='old'),dict(email='other@example.test',userID=uid,hash='old')]:
        execute(setup('collision-'+str(len(results)),collision=collision),'reject')
    print(json.dumps({'classification':'IMPLEMENTER_TEST_REAL_POSTGRESQL_REAL_TLS_SIGNED_SYNTHETIC_IDP_SIMULATED_COMPOSE_NOT_DEX_MFA','postgresVersion':sql('postgres','SHOW server_version;'),'total':len(results),'passed':sum(x['pass'] for x in results),'failed':sum(not x['pass'] for x in results),'results':results},indent=2))
    if not all(x['pass'] for x in results):raise SystemExit(1)
finally:
    if provider is not None:
        provider.terminate();provider.wait(timeout=5)
    for database in databases:
        try:sql('postgres','DROP DATABASE '+database+';')
        except Exception:pass
    if base.parent==Path('/tmp') and base.name.startswith('clinic-bootstrap-integration-'):
        shutil.rmtree(base)
