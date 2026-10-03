import os, pathlib, tempfile, subprocess, json, shutil
snapshot=pathlib.Path(os.environ.get('ACI0283_SNAPSHOT','/mnt/c/Temp/aci0283-review-20260927/snapshot'))
script=snapshot/'infra/docker/production/provision-platform-admin.sh'
results=[]
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-synthetic-review-'))
def run_case(name, compose=True, fail=True, email='review-admin@example.test', initial=None):
    d=base/name; d.mkdir(); (d/'bin').mkdir()
    dex=d/'dex.yaml'; dex.write_text(initial or 'issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients: []\n')
    fake=d/'bin/docker'
    fake.write_text('#!/bin/bash\nif [[ "$*" == *" ps -q "* ]]; then echo fake-pg; exit 0; fi\nif [[ "$1" == exec ]]; then cat > "$PROBE_SQL"; exit '+('55' if fail else '0')+'; fi\nexit '+('55' if fail else '0')+'\n'); fake.chmod(0o700)
    env=os.environ.copy(); env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(d/'creds'),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),PLATFORM_ADMIN_PASSWORD='SYNTHETIC-ONLY-review-password',PLATFORM_ADMIN_EMAIL=email,PROBE_SQL=str(d/'captured.sql'))
    if compose: (d/'compose.yml').write_text('services: {}\n'); (d/'clinical.env').write_text('# synthetic only\n')
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True)
    sql=(d/'captured.sql').read_text() if (d/'captured.sql').exists() else ''
    return {'exit':r.returncode,'successPrinted':'completed successfully' in r.stdout,'credsWritten':(d/'creds').exists(),'dex':dex.read_text(),'sql':sql}
r=run_case('missing-compose',compose=False)
results.append({'probe':'missing-compose','exit':r['exit'],'successPrinted':r['successPrinted'],'credsWritten':r['credsWritten']})
r=run_case('docker-and-pg-fail')
results.append({'probe':'dex-reload-and-psql-fail-55','exit':r['exit'],'successPrinted':r['successPrinted'],'sqlCaptured':bool(r['sql']),'hasTransactionBegin':'BEGIN;' in r['sql'],'hasAuditInsert':'audit' in r['sql'].lower(),'subjectUsesEmail':"'review-admin@example.test', 'ACTIVE'" in r['sql']})
r=run_case('quoted-existing-email',fail=False,initial='issuer: https://example.test/dex\nenablePasswordDB: true\nstaticPasswords:\n  - email: "review-admin@example.test"\n    hash: "old-synthetic-hash"\n    username: existing\n    userID: existing-id\n')
results.append({'probe':'quoted-existing-email','exit':r['exit'],'emailOccurrences':r['dex'].count('review-admin@example.test'),'oldHashStillPresent':'old-synthetic-hash' in r['dex']})
r=run_case('sql-metacharacters',fail=False,email="review@example.test'; SELECT 1; --")
results.append({'probe':'sql-metacharacters','exit':r['exit'],'unescapedStatementInSQL':"'; SELECT 1; --" in r['sql']})
print(json.dumps({'classification':'SYNTHETIC_ONLY_NO_REAL_DOCKER_OR_DB','results':results},indent=2))
# Only this script-created disposable Linux directory is removed; contains synthetic credentials.
assert str(base).startswith('/tmp/aci0283-synthetic-review-')
shutil.rmtree(base)
