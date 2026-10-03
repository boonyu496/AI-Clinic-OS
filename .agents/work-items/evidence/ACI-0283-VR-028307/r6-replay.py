"""Fresh R5 contract probes; synthetic shell/fake Docker, no PostgreSQL or real identity."""
import os,pathlib,tempfile,subprocess,json,shutil,yaml
root=pathlib.Path(os.environ['ACI0283_SNAPSHOT']);script=root/'infra/docker/production/provision-platform-admin.sh'
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-r5-synthetic-'));results=[]
uid='00000000-0000-4000-8000-000000000001'
default='issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients:\n - {id: ai-clinic-doctor-web, public: true}\n'
def probe(name,expect,initial=default,stage='ok',sub='ZXCVBN987654321',verified='true',template=None,suffix='',extra_env='',old_creds=False,probe_marker=False,overrides=None):
    d=base/name;d.mkdir();(d/'bin').mkdir();dex=d/'dex.yaml';creds=d/'creds'
    if initial is not None:dex.write_text(initial)
    if template is not None:(d/'dex.yaml.example').write_text(template)
    if old_creds:creds.write_text('SYNTHETIC_OLD');creds.chmod(0o600)
    (d/'compose.yml').write_text(yaml.safe_dump({'services':{'dex':{'volumes':[str(dex)+':/etc/dex/config.yaml'+suffix+':ro']}}}))
    (d/'clinical.env').write_text('PROD_INTEGRATION_DB=clinic_integration\n'+extra_env)
    fake=d/'bin/docker';fake.write_text('''#!/bin/bash
echo "$1" >> "$AUDIT_CALLS"
if [[ "$*" == *' up -d '* ]]; then
 cp "$DEX_FILE" "$AUDIT_LIVE"
 if [[ "$AUDIT_STAGE" == signal ]]; then kill -TERM "$PPID"; fi
 exit 0
fi
if [[ "$*" == *' ps -q '* ]]; then echo fake-pg; exit 0; fi
if [[ "$1" == exec ]]; then
 cat > "$AUDIT_SQL"
 if [[ "$AUDIT_STAGE" == commit-lost ]]; then touch "$AUDIT_COMMITTED"; exit 55; fi
 if [[ "$AUDIT_STAGE" == sql-fail ]]; then exit 55; fi
 exit 0
fi
exit 0
''');fake.chmod(0o700)
    env=os.environ.copy();env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(creds),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),PLATFORM_ADMIN_EMAIL='review-admin@example.test',PLATFORM_ADMIN_PASSWORD='SYNTHETIC_R5_PASSWORD',PLATFORM_ADMIN_SUBJECT=sub,PLATFORM_ADMIN_SUBJECT_VERIFIED=verified,AUDIT_CALLS=str(d/'calls'),AUDIT_LIVE=str(d/'live'),AUDIT_SQL=str(d/'sql'),AUDIT_COMMITTED=str(d/'private-commit'),AUDIT_STAGE=stage)
    env['TMPDIR']=str(d)
    env.pop('PROBE_COMMITTED',None)
    if probe_marker:(d/'external-marker').touch();env['PROBE_COMMITTED']=str(d/'external-marker')
    if overrides:env.update(overrides)
    r=subprocess.run(['bash',str(script)],env=env,capture_output=True,text=True,timeout=20)
    after=dex.read_text() if dex.exists() else None;calls=(d/'calls').read_text().splitlines() if (d/'calls').exists() else []
    z={'probe':name,'expected':expect,'exit':r.returncode,'sqlCalls':calls.count('exec'),'dockerCalls':len(calls),'dexChanged':after!=initial,'credsExist':creds.is_file(),'oldCredsPreserved':creds.is_file() and creds.read_text()=='SYNTHETIC_OLD' if old_creds else None,'privateCommitMarker':(d/'private-commit').exists(),'outcomeUnknownReported':'OUTCOME_UNKNOWN' in r.stdout+r.stderr,'needsRecoveryReported':'NEEDS_RECOVERY' in r.stdout+r.stderr,'liveDiskDiverged':(d/'live').exists() and (d/'live').read_text()!=after,'backupFilesRemaining':len(list(d.glob('*.backup.*'))),'successPrinted':'local container assembly completed' in r.stdout,'secretPrinted':'SYNTHETIC_R5_PASSWORD' in r.stdout+r.stderr}
    if expect=='zero-write-reject':z['pass']=r.returncode!=0 and not z['dexChanged'] and not creds.exists() and not calls
    elif expect=='signal-full-recovery':z['pass']=r.returncode!=0 and z['sqlCalls']==0 and not z['dexChanged'] and z['oldCredsPreserved'] and not z['liveDiskDiverged']
    elif expect=='unknown-preserve-reconcile':z['pass']=r.returncode!=0 and z['privateCommitMarker'] and z['outcomeUnknownReported'] and z['credsExist']
    elif expect=='marker-not-authority':z['pass']=r.returncode!=0 and not z['dexChanged'] and z['oldCredsPreserved']
    elif expect=='explicit-live-recovery':z['pass']=r.returncode!=0 and z['needsRecoveryReported'] and not z['liveDiskDiverged']
    results.append(z)
    if name=='non-keyword-sub' and (d/'sql').exists():pathlib.Path('/mnt/c/Temp/aci0283-r7-20260927/variant-captured-sql.txt').write_text((d/'sql').read_text())
try:
    probe('non-keyword-sub','zero-write-reject')
    probe('false-proof-flag','zero-write-reject',verified='false')
    probe('empty-existing-dex','zero-write-reject',initial='')
    probe('unvalidated-template-issuer','zero-write-reject',initial=None,template=default.replace('https://example.test/dex','https://other.test/dex'))
    probe('unvalidated-template-client','zero-write-reject',initial=None,template=default.replace('ai-clinic-doctor-web','other-client'))
    probe('mount-target-prefix-only','zero-write-reject',suffix='.wrong')
    probe('env-user-mismatch','zero-write-reject',extra_env='PROD_INTEGRATION_USER=other_user\n')
    probe('mapping-entry-missing-id','zero-write-reject',initial=default+'staticPasswords:\n - {email: other@example.test, hash: old}\n')
    probe('duplicate-identical-target','zero-write-reject',initial=default+'staticPasswords:\n - {email: review-admin@example.test, userID: '+uid+', hash: old1}\n - {email: review-admin@example.test, userID: '+uid+', hash: old2}\n')
    probe('signal-preserve-old-and-dex','signal-full-recovery',stage='signal',old_creds=True)
    probe('real-shape-commit-loss-no-test-marker','unknown-preserve-reconcile',stage='commit-lost')
    probe('external-test-marker-on-clear-failure','marker-not-authority',stage='sql-fail',old_creds=True,probe_marker=True)
    probe('sql-failure-live-configuration','explicit-live-recovery',stage='sql-fail')
    probe('target-email-bound-to-other-id','zero-write-reject',initial=default+'staticPasswords:\n - {email: review-admin@example.test, userID: 00000000-0000-4000-8000-000000000099, hash: old}\n')
    probe('target-id-bound-to-other-email','zero-write-reject',initial=default+'staticPasswords:\n - {email: other@example.test, userID: '+uid+', hash: old}\n')
    print(json.dumps({'classification':'SYNTHETIC_FAKE_DOCKER_NO_REAL_PSQL','total':len(results),'passed':sum(x['pass'] for x in results),'failed':sum(not x['pass'] for x in results),'results':results},indent=2))
finally:
    assert str(base).startswith('/tmp/aci0283-r5-synthetic-');shutil.rmtree(base)
