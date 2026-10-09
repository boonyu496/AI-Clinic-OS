from pathlib import Path
import json,hashlib,shutil,subprocess,os,time
origin=Path('/mnt/c/Temp/clinic-aci0343-offline-materials');task=Path('/var/tmp/clinic-aci0343-offline');assert not task.exists();task.mkdir(mode=0o755)
index=json.loads((origin/'material-index.json').read_text(encoding='utf-8'));h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest();canonical=lambda d:hashlib.sha256(json.dumps({k:v for k,v in d.items()if k!='integrity_sha256'},ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()
assert canonical(index)==index['integrity_sha256'];assert h(origin/index['bundle']['file'])==index['bundle']['sha256']
for p,v in index['custody_files'].items():assert h(origin/p)==v
start=time.monotonic();bundle=task/'source.bundle';shutil.copyfile(origin/index['bundle']['file'],bundle);source=task/'source';subprocess.run(['git','clone','--no-checkout',str(bundle),str(source)],check=True,capture_output=True)
def git(*a):return subprocess.check_output(['git','-C',str(source),*a],stderr=subprocess.STDOUT).decode().strip()
verify=git('bundle','verify',str(bundle));git('checkout','--detach',index['source']['commit_sha']);assert git('rev-parse','HEAD^{tree}')==index['source']['tree_sha'];assert not git('status','--porcelain');assert not(source/'.git/objects/info/alternates').exists();assert not os.environ.get('GIT_ALTERNATE_OBJECT_DIRECTORIES');fsck=git('fsck','--full','--no-reflogs')
for ref,oid in index['freeze_refs'].items():assert git('rev-parse',ref)==oid
custody=task/'custody';shutil.copytree(origin/'custody',custody)
for folder,dirs,files in os.walk(custody):
 for name in files:(Path(folder)/name).chmod(0o444)
 for name in dirs:(Path(folder)/name).chmod(0o555)
custody.chmod(0o555);bundle.chmod(0o444)
bad=task/'corrupt-material.bundle';shutil.copyfile(bundle,bad)
with bad.open('r+b')as f:f.seek(-1,2);b=f.read(1);f.seek(-1,2);f.write(bytes([b[0]^1]))
assert h(bad)!=index['bundle']['sha256'];badindex=dict(index);badindex['source']={'commit_sha':'0'*40,'tree_sha':'0'*40};assert canonical(badindex)!=index['integrity_sha256']
node='/home/chenyu/.local/lib/nodejs/node-v24.20.0-linux-x64/bin/node';p=subprocess.run([node,'/mnt/c/Temp/aci0343-custody-probe.mjs'],capture_output=True,text=True);assert p.returncode==0,p.stdout+p.stderr;probe=json.loads(p.stdout)
result={'work_item_id':'ACI-0343','result':'PASS_OFFLINE_SOURCE_RESTORE_NOT_PRODUCTION_BACKUP','source':index['source'],'accepted_registry_source':index['registry_accepted_source'],'restore_seconds':round(time.monotonic()-start,2),'restored_source_root':str(source),'restored_custody_root':str(custody),'bundle_sha256':h(bundle),'bundle_bytes':bundle.stat().st_size,'freeze_refs_verified':len(index['freeze_refs']),'git_clean':True,'alternates':False,'external_git_object_store_required':False,'full_git_object_connectivity':'PASS','bundle_verify':'PASS','corrupt_bundle_rejected_before_restore':'PASS_SHA256_MISMATCH','modified_index_rejected':'PASS_SELF_HASH_MISMATCH','custody_files':len(index['custody_files']),'native_posix_permissions_restored':True,'source_and_custody_probe':probe,'production_db_backup':False,'production_backup_restore_receipt':False,'deployment_approval':False,'no_deploy':True}
Path('/mnt/c/Temp/aci0343-native-restore-result.json').write_text(json.dumps(result,indent=2)+'\n');Path('/mnt/c/Temp/aci0343-native-fsck.txt').write_text(fsck+'\n'+verify+'\n');print(json.dumps(result))
