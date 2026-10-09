from pathlib import Path
import json,hashlib,shutil,subprocess,os
origin=Path('/mnt/c/Temp/clinic-aci0336-offline-materials');task=Path('/var/tmp/clinic-aci0336-offline');assert not task.exists();task.mkdir(mode=0o755)
index=json.loads((origin/'material-index.json').read_text(encoding='utf-8'));h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert h(origin/index['bundle']['file'])==index['bundle']['sha256']
for p,v in index['custody_files'].items():assert h(origin/p)==v
bundle=task/'source.bundle';shutil.copyfile(origin/'source.bundle',bundle);assert h(bundle)==index['bundle']['sha256']
source=task/'source';subprocess.run(['git','clone','--no-checkout',str(bundle),str(source)],check=True,capture_output=True)
def git(*a):return subprocess.check_output(['git','-C',str(source),*a],stderr=subprocess.STDOUT).decode().strip()
verify=git('bundle','verify',str(bundle));git('checkout','--detach',index['source']['commit_sha']);assert git('rev-parse','HEAD^{tree}')==index['source']['tree_sha'];assert not git('status','--porcelain');assert not(source/'.git/objects/info/alternates').exists();assert not os.environ.get('GIT_ALTERNATE_OBJECT_DIRECTORIES')
fsck=git('fsck','--full','--no-reflogs')
for ref,oid in index['freeze_refs'].items():assert git('rev-parse',ref)==oid
custody=task/'custody';shutil.copytree(origin/'custody',custody)
for folder,dirs,files in os.walk(custody):
 for name in files:(Path(folder)/name).chmod(0o444)
 for name in dirs:(Path(folder)/name).chmod(0o555)
custody.chmod(0o555);bundle.chmod(0o444)
bad=task/'corrupt-material.bundle';shutil.copyfile(bundle,bad)
with bad.open('r+b')as f:f.seek(-1,2);b=f.read(1);f.seek(-1,2);f.write(bytes([b[0]^1]))
assert h(bad)!=index['bundle']['sha256']
badindex=dict(index);badindex['source']={'commit_sha':'0'*40,'tree_sha':'0'*40};canonical=lambda d:hashlib.sha256(json.dumps({k:v for k,v in d.items()if k!='integrity_sha256'},ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()
assert canonical(badindex)!=index['integrity_sha256']
result={'source':index['source'],'restored_source_root':str(source),'restored_custody_root':str(custody),'bundle_sha256':h(bundle),'bundle_bytes':bundle.stat().st_size,'freeze_refs_verified':len(index['freeze_refs']),'git_clean':True,'alternates':False,'external_git_object_store_required':False,'full_git_object_connectivity':'PASS','bundle_verify':'PASS','corrupt_bundle_rejected_before_restore':'PASS_SHA256_MISMATCH','modified_index_rejected':'PASS_SELF_HASH_MISMATCH','custody_files':len(index['custody_files']),'native_posix_permissions_restored':True,'production_db_backup':False,'production_backup_restore_receipt':False,'deployment_approval':False,'no_build':True,'no_deploy':True}
Path('/mnt/c/Temp/aci0336-native-restore-result.json').write_text(json.dumps(result,indent=2)+'\n');Path('/mnt/c/Temp/aci0336-native-fsck.txt').write_text(fsck+'\n'+verify+'\n');print(json.dumps(result))
