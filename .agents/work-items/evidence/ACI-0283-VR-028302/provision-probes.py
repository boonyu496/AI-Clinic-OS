import os,pathlib,tempfile,subprocess,json,shutil,yaml
snapshot=pathlib.Path(os.environ.get('ACI0283_SNAPSHOT','/mnt/c/Temp/aci0283-r2-20260927/snapshot'))
script=snapshot/'infra/docker/production/provision-platform-admin.sh'
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-r2-synthetic-'))
results=[]
def run(name,initial=None,compose=True,reload_exit=0,pg_exit=0,overrides=None,creds_fail=False):
    d=base/name;d.mkdir();(d/'bin').mkdir()
    initial=initial or 'issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients: []\n'
    dex=d/'dex.yaml';dex.write_text(initial)
    fake=d/'bin/docker'
    fake.write_text('#!/bin/bash\nif [[ "$*" == *" ps -q "* ]]; then echo fake-pg; exit 0; fi\nif [[ "$1" == exec ]]; then cat > "$PROBE_SQL"; exit '+str(pg_exit)+'; fi\nexit '+str(reload_exit)+'\n');fake.chmod(0o700)
    env=os.environ.copy();env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(d/'creds'),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),PLATFORM_ADMIN_PASSWORD='SYNTHETIC-ONLY-r2-password',PLATFORM_ADMIN_EMAIL='review-admin@example.test',PROBE_SQL=str(d/'sql'))
    if compose:(d/'compose.yml').write_text('services: {}\n');(d/'clinical.env').write_text('# synthetic only\n')
    if overrides:env.update(overrides)
    if creds_fail:(d/'creds').mkdir()
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True)
    changed=dex.read_text()!=initial
    text=dex.read_text()
    try:parsed=yaml.safe_load(text);entries=parsed.get('staticPasswords',[]);valid=True
    except Exception:entries=[];valid=False
    sql=(d/'sql').read_text() if (d/'sql').exists() else ''
    return dict(exit=r.returncode,successPrinted='completed successfully' in r.stdout,unverifiedPrinted='REAL_RUNTIME_UNVERIFIED' in r.stdout,dexChanged=changed,credsWritten=(d/'creds').is_file(),sqlCaptured=bool(sql),entryCount=len(entries),yamlValid=valid,sql=sql)
def add(name,**kwargs):
    r=run(name,**kwargs);sql=r.pop('sql');r['probe']=name;r['rawUserIdStoredAsSubject']="'00000000-0000-4000-8000-000000000001', 'ACTIVE'" in sql;r['unescapedSQLMarker']="'; SELECT 1; --" in sql;results.append(r);return r
add('missing-compose',compose=False)
add('reload-fails-database-still-called',reload_exit=55,pg_exit=0)
add('database-fails-files-still-changed',pg_exit=55)
add('quoted-existing-email',initial='issuer: https://example.test/dex\nstaticPasswords:\n  - email: "review-admin@example.test"\n    hash: "old-synthetic"\n    username: old\n    userID: old-id\n')
add('reordered-YAML-entry',initial='issuer: https://example.test/dex\nstaticPasswords:\n  - username: old\n    userID: old-id\n    email: "review-admin@example.test"\n    hash: "old-synthetic"\n')
add('duplicate-YAML-email',initial='issuer: https://example.test/dex\nstaticPasswords:\n  - email: "review-admin@example.test"\n    hash: "one"\n    userID: one\n  - email: "review-admin@example.test"\n    hash: "two"\n    userID: two\n')
add('tenant-SQL-metacharacters',overrides={'TENANT_ID':"ten_review'; SELECT 1; --"})
add('issuer-SQL-metacharacters',overrides={'OIDC_ISSUER':"https://example.test/dex'; SELECT 1; --"})
add('username-YAML-new-entry',overrides={'PLATFORM_ADMIN_USERNAME':'review"\n  - email: "injected@example.test"\n    hash: "synthetic"\n    username: "injected'})
add('credential-write-fails-after-dex-write',creds_fail=True)
add('email-SQL-metacharacters-blocked',overrides={'PLATFORM_ADMIN_EMAIL':"review@example.test'; SELECT 1; --"})
print(json.dumps({'classification':'LOCAL_SYNTHETIC_FAKE_DOCKER_NOT_REAL_DB','results':results},indent=2))
assert str(base).startswith('/tmp/aci0283-r2-synthetic-');shutil.rmtree(base)
