"""VR-028307 same-contract independent probes: real shell, synthetic files, private fake Docker. No real OIDC/PostgreSQL."""
import os,pathlib,tempfile,subprocess,json,shutil,yaml,time,re
root=pathlib.Path(os.environ['ACI0283_SNAPSHOT'])
script=root/'infra/docker/production/provision-platform-admin.sh'
base=pathlib.Path(tempfile.mkdtemp(prefix='aci0283-r7-synthetic-'));results=[]
uid='00000000-0000-4000-8000-000000000001'
default='issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients:\n - {id: ai-clinic-doctor-web, public: true}\n'
ordinary='ZXCVR7OPAQUESUB456'
def probe(name,expect,stage='ok',sub='synthetic-platform-admin-r7',proof=None,extra=None,initial=default,marker=False):
    d=base/name;d.mkdir();(d/'bin').mkdir();dex=d/'dex.yaml';creds=d/'creds'
    dex.write_text(initial);creds.write_text('SYNTHETIC_R7_OLD');creds.chmod(0o600)
    (d/'live').write_text(initial)
    (d/'compose.yml').write_text(yaml.safe_dump({'services':{'dex':{'volumes':[str(dex)+':/etc/dex/config.yaml:ro']}}}))
    (d/'clinical.env').write_text('PROD_INTEGRATION_DB=clinic_integration\nPROD_INTEGRATION_USER=clinic_int\n')
    fake=d/'bin/docker';fake.write_text('''#!/bin/bash
echo "$1" >> "$FIXTURE_CALLS"
if [[ "$*" == *' up -d '* ]]; then
 n=0; [ -f "$FIXTURE_COUNT" ] && n=$(cat "$FIXTURE_COUNT"); n=$((n+1)); echo "$n" > "$FIXTURE_COUNT"
 if [[ "$FIXTURE_STAGE" == restore-fail && $n -gt 1 ]]; then exit 77; fi
 cp "$DEX_FILE" "$FIXTURE_LIVE"
 if [[ "$FIXTURE_STAGE" == signal && $n -eq 1 ]]; then kill -TERM "$PPID"; fi
 exit 0
fi
if [[ "$*" == *' ps -q '* ]]; then echo fake-pg; exit 0; fi
if [[ "$1" == exec ]]; then
 cat > "$FIXTURE_SQL"
 if [[ "$FIXTURE_STAGE" == commit-lost ]]; then echo synthetic-transaction-committed > "$FIXTURE_RECEIPT"; exit 55; fi
 if [[ "$FIXTURE_STAGE" == sql-fail || "$FIXTURE_STAGE" == restore-fail ]]; then exit 55; fi
 exit 0
fi
exit 0
''');fake.chmod(0o700)
    env=os.environ.copy()
    for k in list(env):
        if k.startswith(('AUDIT_','REVIEW_','PROBE_','TEST_','FAULT_','PLATFORM_ADMIN_')):env.pop(k,None)
    env.update(PATH=str(d/'bin')+':'+env['PATH'],ROOT=str(d),DEX_FILE=str(dex),CREDS_OUTPUT=str(creds),COMPOSE_FILE=str(d/'compose.yml'),ENV_FILE=str(d/'clinical.env'),OIDC_ISSUER='https://example.test/dex',PLATFORM_ADMIN_EMAIL='review-admin@example.test',PLATFORM_ADMIN_PASSWORD='SYNTHETIC_R7_PASSWORD',PLATFORM_ADMIN_SUBJECT=sub,PLATFORM_ADMIN_SUBJECT_VERIFIED='true',FIXTURE_CALLS=str(d/'calls'),FIXTURE_LIVE=str(d/'live'),FIXTURE_SQL=str(d/'sql'),FIXTURE_STAGE=stage,FIXTURE_COUNT=str(d/'reload-count'),FIXTURE_RECEIPT=str(d/'transaction-receipt'),TMPDIR=str(d))
    if proof is not None:env['PLATFORM_ADMIN_IDENTITY_PROOF']=json.dumps(proof)
    if extra:env.update(extra)
    if marker:(d/'receipt-approved').touch();env['PROBE_COMMITTED']=str(d/'receipt-approved')
    r=subprocess.run(['bash',str(script)],cwd=d,env=env,capture_output=True,text=True,timeout=20)
    calls=(d/'calls').read_text().splitlines() if (d/'calls').exists() else []
    z={'probe':name,'expected':expect,'exit':r.returncode,'sqlCalls':calls.count('exec'),'dockerCalls':len(calls),'dexChanged':dex.read_text()!=initial,'oldCredsPreserved':creds.exists() and creds.read_text()=='SYNTHETIC_R7_OLD','credsExist':creds.exists(),'liveDiskDiverged':(d/'live').read_text()!=dex.read_text(),'privateCommitReceipt':(d/'transaction-receipt').exists(),'outcomeUnknown':'OUTCOME_UNKNOWN' in r.stdout+r.stderr,'needsRecovery':'NEEDS_RECOVERY' in r.stdout+r.stderr,'restoredClaim':'Dex configuration restored to initial state' in r.stdout+r.stderr,'backupsRetained':len(list(d.glob('*.backup.*'))),'secretLogged':'SYNTHETIC_R7_PASSWORD' in r.stdout+r.stderr,'scope':'IDENTITY_NEGATIVE' if expect=='zero-write-reject' and sub==ordinary else 'STAGE_REACHABILITY_USING_CANDIDATE_SYNTHETIC_PREFIX_BYPASS'}
    if expect=='zero-write-reject':z['pass']=r.returncode!=0 and not z['dexChanged'] and z['oldCredsPreserved'] and not calls
    elif expect=='unknown-preserve':z['pass']=r.returncode!=0 and z['privateCommitReceipt'] and z['outcomeUnknown'] and creds.exists() and not z['oldCredsPreserved']
    elif expect=='marker-no-authority':z['pass']=r.returncode!=0 and not z['outcomeUnknown'] and not z['dexChanged'] and z['oldCredsPreserved'] and not z['liveDiskDiverged']
    elif expect=='signal-restored':z['pass']=r.returncode!=0 and z['sqlCalls']==0 and not z['dexChanged'] and z['oldCredsPreserved'] and not z['liveDiskDiverged']
    elif expect=='recovery-failure-preserve':z['pass']=r.returncode!=0 and z['needsRecovery'] and not z['restoredClaim'] and z['backupsRetained']>0
    z['diagnostics']=[line for line in (r.stdout+r.stderr).splitlines() if 'ERROR' in line or 'WARN' in line or 'OUTCOME_UNKNOWN' in line]
    results.append(z)
    if name=='unsigned-json-proof':pathlib.Path('/mnt/c/Temp/aci0283-r7-20260927/captured-sql.txt').write_text((d/'sql').read_text() if (d/'sql').exists() else 'NO SQL EXECUTED\n')
try:
    p={'sub':ordinary,'iss':'https://example.test/dex','aud':'ai-clinic-doctor-web','exp':int(time.time())+3600}
    probe('no-proof-ordinary-sub','zero-write-reject',sub=ordinary)
    probe('unsigned-json-proof','zero-write-reject',sub=ordinary,proof=p)
    probe('wrong-issuer-proof','zero-write-reject',sub=ordinary,proof={**p,'iss':'https://other.test/dex'})
    probe('wrong-audience-proof','zero-write-reject',sub=ordinary,proof={**p,'aud':'other-client'})
    probe('expired-proof','zero-write-reject',sub=ordinary,proof={**p,'exp':1})
    probe('synthetic-prefix-no-proof','zero-write-reject')
    probe('caller-fault-stage-bypass','zero-write-reject',sub=ordinary,extra={'TEST_STAGE':'timeout'})
    probe('commit-loss-private-receipt','unknown-preserve',stage='commit-lost')
    probe('benign-name-spoof-marker','marker-no-authority',stage='sql-fail',marker=True)
    probe('signal-live-restore-private-fixture','signal-restored',stage='signal')
    probe('failed-runtime-restore-retain-material','recovery-failure-preserve',stage='restore-fail')
    probe('complete-target-email-collision','zero-write-reject',initial=default+'staticPasswords:\n - {email: review-admin@example.test, userID: 00000000-0000-4000-8000-000000000099, hash: old}\n')
    probe('complete-target-id-collision','zero-write-reject',initial=default+'staticPasswords:\n - {email: other@example.test, userID: '+uid+', hash: old}\n')
    print(json.dumps({'classification':'SYNTHETIC_REAL_SHELL_PRIVATE_FAKE_DOCKER_NO_REAL_IDENTITY_OR_PSQL','total':len(results),'passed':sum(x['pass'] for x in results),'failed':sum(not x['pass'] for x in results),'results':results},indent=2))
finally:
    assert base.parent==pathlib.Path('/tmp') and base.name.startswith('aci0283-r7-synthetic-')
    shutil.rmtree(base)
