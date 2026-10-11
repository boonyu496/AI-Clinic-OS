from pathlib import Path
import subprocess,json,hashlib,tarfile,datetime,copy
root=Path('D:/chengxu/Clinic Management System');wt=Path('C:/Users/陈雨/.codex/worktrees/aci0362-empty-scribe-draft/Clinic Management System');folder=root/'.agents/work-items/evidence/ACI-0362-test-site-publication';sha='ad377a6c576dd7372c3894008d0fad63ae0c96ce';H=lambda b:hashlib.sha256(b).hexdigest()
assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=wt).decode().strip()==sha
assert not subprocess.check_output(['git','status','--porcelain'],cwd=wt).strip()
v=json.loads((root/'.agents/work-items/validation-reports/ACI-0362-VR-036202.json').read_text(encoding='utf-8-sig'));assert v['conclusion']=='PASS' and v['commit_or_tree_ref']==sha
z=copy.deepcopy(v);h=z.pop('integrity_sha256');assert H(json.dumps(z,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode())==h
build=json.loads((root/'.agents/work-items/evidence/ACI-0362-r2-exact-build/manifest.json').read_text());assert build['candidate_sha']==sha and build['build_source_clean_before_and_after']
for app,base in [('doctor-web','apps/doctor-web/dist'),('integration','services/integration/dist')]:
 for f,h in build['artifacts'][app]['files'].items():assert H((wt/base/f).read_bytes())==h,f
source=Path('C:/Temp/aci0362-ad377a6c-source.tar');assert not source.exists()
paths=['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','tsconfig.base.json','.npmrc','services','packages','apps','infra/docker/production/Dockerfile.integration']
subprocess.run(['git','archive','--format=tar','-o',str(source),sha]+paths,cwd=wt,check=True)
with tarfile.open(source) as t:
 members=t.getmembers();assert all(not ('/node_modules/' in m.name or '/dist/' in m.name or m.name.endswith('/.env')) for m in members)
package=Path('C:/Temp/aci0362-ad377a6c-static.tar.gz');assert not package.exists()
with tarfile.open(package,'w:gz') as t:
 for f in build['artifacts']['doctor-web']['files']:t.add(wt/'apps/doctor-web/dist'/f,arcname='site/'+f,recursive=False)
receipt={'candidate_sha':sha,'tree_sha':build['tree_sha'],'source_package':str(source),'source_sha256':H(source.read_bytes()),'source_members':len(members),'source_bytes':source.stat().st_size,'static_package':str(package),'static_sha256':H(package.read_bytes()),'static_bytes':package.stat().st_size,'build_receipt_sha256':H((root/'.agents/work-items/evidence/ACI-0362-r2-exact-build/manifest.json').read_bytes()),'vr_raw_sha256':H((root/'.agents/work-items/validation-reports/ACI-0362-VR-036202.json').read_bytes()),'created_at':datetime.datetime.now(datetime.timezone.utc).isoformat()}
(folder/'packages.json').write_text(json.dumps(receipt,indent=2)+'\n');print(receipt)
ssh=['ssh','-i','C:/Users/陈雨/Downloads/manus.pem','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','root@82.156.85.60']
for p in [source,package]:
 with p.open('rb') as s:
  q=subprocess.run(ssh+['umask 077; cat > /tmp/'+p.name],stdin=s,capture_output=True,timeout=180);assert q.returncode==0,'UPLOAD_FAILED'
print('UPLOADED_EXACT_PACKAGES')
