import pathlib,subprocess,json,time,concurrent.futures
root=pathlib.Path.cwd(); out=root/'.agents/work-items/evidence/ACI-0285-VR-028501'; snap='C:/Temp/clinic-aci0285-vr028501-frozen'
commands=[('self-test','node infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs --self-test'),('unit','node --test infra/operations/pre-pilot-gates/verify-clin-core-e2e.test.mjs'),('route-contract','node infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs --local-http-contract'),('probes','corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/reviewer-probes.test.ts --maxWorkers=2'),('target-regression','corepack pnpm --filter @ai-clinic/integration exec vitest run src/adapters/medplum/medplum-clinical-gateway.test.ts src/database/patient-confirmation-gate.test.ts src/database/patient-confirmation-audit-repository.test.ts src/patient-confirmation-runtime.test.ts src/routes/vitals-allergies.test.ts src/domain/authorization.test.ts --maxWorkers=2'),('typecheck','corepack pnpm typecheck'),('governance','corepack pnpm validate:agent-governance'),('work-items','corepack pnpm validate:work-items'),('handoffs','corepack pnpm validate:handoffs'),('sensitive-logs','corepack pnpm scan:sensitive-logs'),('lint','corepack pnpm exec eslint infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs infra/operations/pre-pilot-gates/verify-clin-core-e2e.test.mjs services/integration/src/routes/patients.test.ts'),('format','corepack pnpm exec prettier --check infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs infra/operations/pre-pilot-gates/verify-clin-core-e2e.test.mjs services/integration/src/routes/patients.test.ts'),('docker','docker info --format "{{.ServerVersion}}"')]
def run(pair):
 name,cmd=pair;t=time.time()
 try:
  p=subprocess.run(['powershell','-NoProfile','-Command',cmd],cwd=snap,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=180)
  output=p.stdout;code=p.returncode
 except subprocess.TimeoutExpired as e:output=(e.stdout or b'')+b'\nREVIEW TIMEOUT';code=124
 (out/(name+'.log')).write_bytes(output)
 r={'name':name,'command':cmd,'exit_code':code,'duration_seconds':round(time.time()-t,2),'cwd':snap,'status':'PASS' if code==0 else 'FAIL','evidence':name+'.log'}
 print(json.dumps(r),flush=True);return r
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool: results=list(pool.map(run,commands))
(out/'check-results.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf-8')
