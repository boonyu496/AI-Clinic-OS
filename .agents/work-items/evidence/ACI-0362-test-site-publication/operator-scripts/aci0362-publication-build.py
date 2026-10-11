from pathlib import Path
import subprocess,json
root=Path('D:/chengxu/Clinic Management System');folder=root/'.agents/work-items/evidence/ACI-0362-test-site-publication';pkg=json.loads((folder/'packages.json').read_text());build=json.loads((root/'.agents/work-items/evidence/ACI-0362-r2-exact-build/manifest.json').read_text());ssh=['ssh','-i','C:/Users/陈雨/Downloads/manus.pem','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','root@82.156.85.60']
script=r'''
import subprocess,json,pathlib,hashlib,tarfile,datetime
H=lambda b:hashlib.sha256(b).hexdigest();base=pathlib.Path('/opt/clinic-os/build/ad377a6c-20261011-aci0362');source=pathlib.Path('/tmp/aci0362-ad377a6c-source.tar');assert H(source.read_bytes())=='SOURCE_HASH';assert not base.exists() or not any(base.iterdir());base.mkdir(parents=True,exist_ok=True)
with tarfile.open(source) as t:
 assert all(not pathlib.PurePosixPath(m.name).is_absolute() and '..' not in pathlib.PurePosixPath(m.name).parts for m in t.getmembers());assert all(not m.issym() and not m.islnk() for m in t.getmembers());t.extractall(base)
tag='clinic-os/production-integration:ad377a6c-aci0362';log=base/'docker-build.log'
with log.open('wb') as output:p=subprocess.run(['nice','-n','10','docker','build','--build-arg','REVISION=ad377a6c576dd7372c3894008d0fad63ae0c96ce','-f','infra/docker/production/Dockerfile.integration','-t',tag,'.'],cwd=base,stdout=output,stderr=subprocess.STDOUT)
assert p.returncode==0,'IMAGE_BUILD_FAILED log='+str(log)
d=json.loads(subprocess.check_output(['docker','image','inspect',tag]))[0];assert d['Config']['Labels']['org.opencontainers.image.revision']=='ad377a6c576dd7372c3894008d0fad63ae0c96ce'
name='aci0362-inspect-ad377a6c';subprocess.run(['docker','create','--name',name,d['Id']],check=True,stdout=subprocess.DEVNULL)
try:subprocess.run(['docker','cp',name+':/app/dist',str(base/'inspected-dist')],check=True)
finally:subprocess.run(['docker','rm',name],check=True,stdout=subprocess.DEVNULL)
files={p.relative_to(base/'inspected-dist').as_posix():H(p.read_bytes()) for p in sorted((base/'inspected-dist').rglob('*')) if p.is_file()}
r={'candidate_sha':'ad377a6c576dd7372c3894008d0fad63ae0c96ce','image_id':d['Id'],'tag':tag,'revision':d['Config']['Labels']['org.opencontainers.image.revision'],'image_size':d['Size'],'image_created':d['Created'],'build_context':str(base),'source_sha256':H(source.read_bytes()),'dockerfile_sha256':H((base/'infra/docker/production/Dockerfile.integration').read_bytes()),'lockfile_sha256':H((base/'pnpm-lock.yaml').read_bytes()),'build_log_sha256':H(log.read_bytes()),'compiled_files':files,'finished_at':datetime.datetime.now(datetime.timezone.utc).isoformat()};(base/'build-receipt.json').write_text(json.dumps(r,indent=2)+'\n');print(json.dumps(r))
'''.replace('SOURCE_HASH',pkg['source_sha256'])
p=subprocess.run(ssh+['python3','-'],input=script.encode(),capture_output=True,timeout=1800)
if p.returncode:
 (folder/'image-build-failure.txt').write_text(p.stderr.decode(errors='replace')[-1500:]);raise RuntimeError('IMAGE_BUILD_FAILED '+p.stderr.decode(errors='replace')[-400:])
r=json.loads(p.stdout);(folder/'image-build.json').write_text(json.dumps(r,indent=2)+'\n');assert r['compiled_files']==build['artifacts']['integration']['files'],'COMPILED_BYTES_MISMATCH'
print('EXACT_IMAGE_BUILT',r['image_id'],'MATCHED_COMPILED_FILES',len(r['compiled_files']))
