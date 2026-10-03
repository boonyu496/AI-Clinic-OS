"""VR-028304 independent fault probes: real shell, synthetic local files, fake Docker."""
import os,pathlib,tempfile,subprocess,json,shutil,yaml,re
script=pathlib.Path(os.environ['ACI0283_SNAPSHOT'])/'infra/docker/production/provision-platform-admin.sh'
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-r4-synthetic-'));out=[]
uid='00000000-0000-4000-8000-000000000001'
default='issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients:\n - {id: ai-clinic-doctor-web, public: true}\n'
def run(name,expected,initial=default,overrides=None,stage='ok',absent=False,template=False,old_creds=False,mount=None,env_extra='',no_compose=False):
    d=base/name;d.mkdir();(d/'bin').mkdir();dex=d/'dex.yaml';creds=d/'creds'
    if not absent:dex.write_text(initial)
    if template:(d/'dex.yaml.example').write_text(default)
    if old_creds:creds.write_text('SYNTHETIC_OLD_CREDENTIAL');creds.chmod(0o600)
    if not no_compose:
        (d/'compose.yml').write_text(yaml.safe_dump({'services':{'dex':{'volumes':[(mount or str(dex))+':/etc/dex/config.yaml:ro']}}}))
        (d/'clinical.env').write_text('PROD_INTEGRATION_DB=clinic_integration\n'+env_extra)
    fake=d/'bin/docker'
    fake.write_text('''#!/bin/bash
printf '%s\n' "$1" >> "$PROBE_CALLS"
if [[ "$*" == *' up -d '* ]]; then
  cp "$DEX_FILE" "$PROBE_LIVE"
  if [[ "$PROBE_STAGE" == reload-fail ]]; then exit 55; fi
  if [[ "$PROBE_STAGE" == signal ]]; then kill -TERM "$PPID"; fi
  exit 0
fi
if [[ "$*" == *' ps -q '* ]]; then
  if [[ "$PROBE_STAGE" == ps-fail ]]; then exit 55; fi
  if [[ "$PROBE_STAGE" != ps-empty ]]; then echo fake-pg; fi
  exit 0
fi
if [[ "$1" == exec ]]; then
  cat > "$PROBE_SQL"
  if [[ "$PROBE_STAGE" == commit-lost ]]; then touch "$PROBE_COMMITTED"; exit 55; fi
  if [[ "$PROBE_STAGE" == sql-fail ]]; then exit 55; fi
  exit 0
fi
exit 0
''');fake.chmod(0o700)
    env=os.environ.copy();env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(creds),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),PLATFORM_ADMIN_PASSWORD='SYNTHETIC-ONLY-r4',PLATFORM_ADMIN_EMAIL='review-admin@example.test',PLATFORM_ADMIN_SUBJECT='synthetic-opaque-sub',PLATFORM_ADMIN_SUBJECT_VERIFIED='true',PROBE_CALLS=str(d/'calls'),PROBE_SQL=str(d/'sql'),PROBE_LIVE=str(d/'live.yaml'),PROBE_COMMITTED=str(d/'committed'),PROBE_STAGE=stage)
    if overrides:env.update(overrides)
    r=subprocess.run(['bash',str(script)],env=env,text=True,capture_output=True,timeout=20)
    after=dex.read_text() if dex.exists() else None;calls=(d/'calls').read_text().splitlines() if (d/'calls').exists() else []
    sql=(d/'sql').read_text() if (d/'sql').exists() else ''
    body=re.search(r'DO \$\$(.*?)END \$\$;',sql,re.S)
    try:entries=(yaml.safe_load(after) or {}).get('staticPasswords',[]) if after else []
    except Exception:entries=[]
    z={'probe':name,'expected':expected,'exit':r.returncode,'dexChanged':after!=(None if absent else initial),'dexExists':dex.exists(),'credsExists':creds.is_file(),'oldCredsPreserved':creds.is_file() and creds.read_text()=='SYNTHETIC_OLD_CREDENTIAL' if old_creds else None,'sqlCalls':calls.count('exec'),'dockerCalls':len(calls),'recoveryReports':(r.stdout+r.stderr).count('NEEDS_RECOVERY'),'successPrinted':'local container assembly completed' in r.stdout,'liveDiskDiverged':(d/'live.yaml').exists() and (d/'live.yaml').read_text()!=after,'committedMarker':(d/'committed').exists(),'outcomeUnknownReported':'OUTCOME_UNKNOWN' in r.stdout+r.stderr,'secretLeak':'SYNTHETIC_SECRET_MARKER' in r.stdout+r.stderr,'dollarQuotedPsqlVars':len(re.findall(r":'[a-z_]+'",body.group(1))) if body else 0,'entryCount':len(entries),'nonMappingOriginalDropped':bool(' - invalid-entry' in initial and not any(not isinstance(x,dict) for x in entries))}
    if expected=='zero-write-reject':z['contractPassed']=r.returncode!=0 and not z['dexChanged'] and not creds.exists() and not calls
    elif expected=='old-credentials-preserved':z['contractPassed']=r.returncode!=0 and z['oldCredsPreserved']
    elif expected=='exact-byte-recovery':z['contractPassed']=r.returncode!=0 and not z['dexChanged']
    elif expected=='unknown-outcome-reconcile':z['contractPassed']=z['outcomeUnknownReported'] and z['committedMarker'] and creds.exists()
    elif expected=='signal-stop':z['contractPassed']=r.returncode!=0 and z['sqlCalls']==0
    elif expected=='no-secret-log':z['contractPassed']=r.returncode!=0 and not z['secretLeak']
    elif expected=='valid-config-only':z['contractPassed']=r.returncode==0 and z['entryCount']==2 and creds.is_file() and (creds.stat().st_mode&0o777)==0o600
    elif expected=='valid-SQL-template':z['contractPassed']=z['sqlCalls']==1 and z['dollarQuotedPsqlVars']==0
    out.append(z)
    if name=='valid-runtime-SQL':pathlib.Path('/mnt/c/Temp/aci0283-r7-20260927/captured-sql.txt').write_text(sql)
try:
    run('valid-runtime-SQL','valid-SQL-template')
    run('forged-verification-flag','zero-write-reject',overrides={'PLATFORM_ADMIN_SUBJECT':'arbitrary-forged-sub'})
    run('raw-UUID-sub-with-true','zero-write-reject',overrides={'PLATFORM_ADMIN_SUBJECT':uid})
    run('same-basename-wrong-mount','zero-write-reject',mount='/unrelated/path/dex.yaml')
    run('wrong-client','zero-write-reject',overrides={'CLIENT_ID':'wrong-client'})
    run('missing-issuer','zero-write-reject',initial='enablePasswordDB: true\nstaticClients: []\n')
    run('missing-dex-template-before-missing-compose','zero-write-reject',absent=True,template=True,no_compose=True)
    run('reload-failure-exact-bytes','exact-byte-recovery',stage='reload-fail')
    run('ps-failure-exact-bytes','exact-byte-recovery',stage='ps-fail')
    run('ps-empty-exact-bytes','exact-byte-recovery',stage='ps-empty')
    run('sql-failure-exact-bytes','exact-byte-recovery',stage='sql-fail')
    run('existing-credentials-runtime-failure','old-credentials-preserved',stage='sql-fail',old_creds=True)
    run('commit-succeeded-response-lost','unknown-outcome-reconcile',stage='commit-lost')
    run('TERM-during-reload','signal-stop',stage='signal')
    run('http-issuer-rejected','zero-write-reject',overrides={'OIDC_ISSUER':'http://example.test/dex'})
    run('issuer-SQL-marker-rejected','zero-write-reject',overrides={'OIDC_ISSUER':"https://example.test/dex'; SELECT 1; --"})
    run('subject-missing','zero-write-reject',overrides={'PLATFORM_ADMIN_SUBJECT':''})
    run('issuer-mismatch','zero-write-reject',overrides={'OIDC_ISSUER':'https://other.test/dex'})
    run('email-userid-conflict','zero-write-reject',initial=default+'staticPasswords:\n - {email: review-admin@example.test, userID: different-id}\n')
    run('userinfo-conflict','zero-write-reject',initial=default+'staticPasswords:\n - {email: other@example.test, userID: '+uid+'}\n')
    run('invalid-entry-preservation','zero-write-reject',initial=default+'staticPasswords:\n - invalid-entry\n')
    run('malformed-YAML-log-secret','no-secret-log',initial=default+"privateConfig: ['SYNTHETIC_SECRET_MARKER\n")
    run('valid-config-preserve','valid-config-only',initial=default+'staticPasswords:\n - {email: other@example.test, userID: other-id, hash: old}\n',overrides={'CONFIG_ONLY':'true'})
    print(json.dumps({'classification':'SYNTHETIC_REAL_SHELL_FAKE_DOCKER_NOT_REAL_PSQL','total':len(out),'passed':sum(x['contractPassed'] for x in out),'failed':sum(not x['contractPassed'] for x in out),'results':out},indent=2))
finally:
    assert str(base).startswith('/tmp/aci0283-r4-synthetic-');shutil.rmtree(base)
