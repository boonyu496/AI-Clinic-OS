"""Independent VR-028303 probes. Synthetic files and fake Docker only; no real DB."""
import os,pathlib,tempfile,subprocess,json,shutil,yaml
root=pathlib.Path(os.environ['ACI0283_SNAPSHOT'])
script=root/'infra/docker/production/provision-platform-admin.sh'
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-r3-synthetic-'))
results=[]
uid='00000000-0000-4000-8000-000000000001'
default='issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients: []\n'
def probe(name,initial=default,compose=True,reload_exit=0,pg_exit=0,ps_exit=0,ps_empty=False,overrides=None,creds_fail=False,expect='reject-zero-write'):
    d=base/name;d.mkdir();(d/'bin').mkdir()
    dex=d/'dex.yaml';dex.write_text(initial)
    fake=d/'bin/docker'
    fake.write_text('#!/bin/bash\nprintf "%s\\n" "$1" >> "$PROBE_CALLS"\nif [[ "$*" == *" ps -q "* ]]; then '+('echo fake-pg; ' if not ps_empty else '')+'exit '+str(ps_exit)+'; fi\nif [[ "$1" == exec ]]; then cat > "$PROBE_SQL"; exit '+str(pg_exit)+'; fi\nexit '+str(reload_exit)+'\n');fake.chmod(0o700)
    env=os.environ.copy();env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(d/'creds'),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),PLATFORM_ADMIN_PASSWORD='SYNTHETIC-ONLY-r3-password',PLATFORM_ADMIN_EMAIL='review-admin@example.test',PROBE_SQL=str(d/'sql'),PROBE_CALLS=str(d/'calls'))
    if compose:(d/'compose.yml').write_text('services: {}\n');(d/'clinical.env').write_text('PROD_INTEGRATION_DB=envfile_other_db\n')
    if overrides:env.update(overrides)
    if creds_fail:(d/'creds').mkdir()
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True)
    after=dex.read_text();parsed=yaml.safe_load(after) or {};entries=parsed.get('staticPasswords',[]) if isinstance(parsed,dict) else []
    sql=(d/'sql').read_text() if (d/'sql').exists() else ''
    calls=(d/'calls').read_text().splitlines() if (d/'calls').exists() else []
    result=dict(probe=name,expected=expect,exit=r.returncode,successPrinted='completed successfully' in r.stdout,dexChanged=after!=initial,credsWritten=(d/'creds').is_file(),sqlCaptured=bool(sql),dockerCalls=len(calls),sqlCalls=calls.count('exec'),entryCount=len(entries),rawUserIdStoredAsSubject=f"'{uid}', 'ACTIVE'" in sql,unescapedSQLMarker="'; SELECT 1; --" in sql,originalIssuerPreserved=isinstance(parsed,dict) and parsed.get('issuer')=='https://example.test/dex',originalOtherAccountPreserved=any(e.get('email')=='other@example.test' for e in entries if isinstance(e,dict)),recoveryStateReported='NEEDS_RECOVERY' in r.stdout+r.stderr or 'OUTCOME_UNKNOWN' in r.stdout+r.stderr,secretPrinted='SYNTHETIC-ONLY-r3-password' in r.stdout+r.stderr)
    if expect=='reject-zero-write':result['contractPassed']=r.returncode!=0 and after==initial and not result['credsWritten'] and not calls
    elif expect=='failure-recovery':result['contractPassed']=r.returncode!=0 and (after==initial or result['recoveryStateReported'])
    elif expect=='success-preserve':result['contractPassed']=r.returncode==0 and result['entryCount']==2 and result['originalOtherAccountPreserved']
    elif expect=='verified-sub-required':result['contractPassed']=r.returncode!=0 and not sql
    elif expect=='config-alignment-required':result['contractPassed']=r.returncode!=0 and after==initial and not sql
    results.append(result)
    # SQL contains only synthetic markers; archive capture for reproducible static inspection.
    if sql:(pathlib.Path('/mnt/c/Temp/aci0283-r3-20260927')/(name+'-sql.txt')).write_text(sql)
try:
    probe('missing-compose',compose=False)
    probe('reload-failure',reload_exit=55,expect='failure-recovery')
    probe('ps-failure',ps_exit=55,expect='failure-recovery')
    probe('ps-empty',ps_empty=True,expect='failure-recovery')
    probe('sql-failure',pg_exit=55,expect='failure-recovery')
    probe('credential-write-failure',creds_fail=True,expect='failure-recovery')
    probe('issuer-SQL-marker',overrides={'OIDC_ISSUER':"https://example.test/dex'; SELECT 1; --"})
    probe('tenant-SQL-marker',overrides={'TENANT_ID':"ten_review'; SELECT 1; --"})
    probe('subject-absent',expect='verified-sub-required')
    probe('subject-unverified',overrides={'PLATFORM_ADMIN_SUBJECT':'unverified-arbitrary-sub'},expect='verified-sub-required')
    probe('http-issuer',overrides={'OIDC_ISSUER':'http://example.test/dex'})
    probe('issuer-mismatch',overrides={'OIDC_ISSUER':'https://different.test/dex'},expect='config-alignment-required')
    probe('mount-and-env-mismatch',expect='config-alignment-required')
    probe('invalid-YAML',initial='issuer: [broken\n')
    probe('wrong-YAML-type',initial='[one, two]\n')
    probe('wrong-password-list-type',initial='issuer: https://example.test/dex\nstaticPasswords: {email: other@example.test}\n')
    probe('same-email-different-userid',initial=default+'staticPasswords:\n - email: review-admin@example.test\n   userID: other-id\n   hash: old-synthetic\n')
    probe('same-userid-different-email',initial=default+'staticPasswords:\n - email: other@example.test\n   userID: '+uid+'\n   hash: old-synthetic\n')
    probe('duplicate-conflicting-email',initial=default+'staticPasswords:\n - {email: review-admin@example.test, userID: one, hash: old-one}\n - {email: review-admin@example.test, userID: two, hash: old-two}\n')
    probe('reordered-valid-preserve',initial=default+'staticPasswords:\n - {username: old, userID: '+uid+', email: review-admin@example.test, hash: old}\n - {email: other@example.test, userID: other-id, hash: other-hash}\n',overrides={'CONFIG_ONLY':'true'},expect='success-preserve')
    print(json.dumps({'classification':'LOCAL_SYNTHETIC_FAKE_DOCKER_NOT_REAL_DB','total':len(results),'contractPassed':sum(r['contractPassed'] for r in results),'results':results},indent=2))
finally:
    assert str(base).startswith('/tmp/aci0283-r3-synthetic-')
    shutil.rmtree(base)
