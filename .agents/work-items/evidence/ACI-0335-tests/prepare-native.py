from pathlib import Path
import subprocess,shutil,json,re,os
task=Path('/var/tmp/clinic-aci0335-e5cb365b');assert not task.exists();task.mkdir(mode=0o755)
source=task/'source';source.mkdir()
def git(*a):return subprocess.check_output(['git','-C',str(source),*a],stderr=subprocess.STDOUT).decode().strip()
git('init');(source/'.git/objects/info/alternates').write_text('/mnt/d/chengxu/Clinic Management System/.git/objects\n')
for line in Path('/mnt/c/Temp/aci0335-tags.txt').read_text(encoding='utf-8-sig').splitlines():
 oid,ref=line.split();assert re.fullmatch('[a-f0-9]{40}',oid)and ref.startswith('refs/tags/');git('update-ref',ref,oid)
git('checkout','--detach','e5cb365b06b023575423f1d8db0e6f2723d63f7d');assert not git('status','--porcelain')
origin=Path('/mnt/c/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/.agents/work-items/evidence/ACI-0335-custody');custody=task/'custody';shutil.copytree(origin,custody)
for folder,dirs,files in os.walk(custody):
 for name in files:(Path(folder)/name).chmod(0o444)
 for name in dirs:(Path(folder)/name).chmod(0o555)
custody.chmod(0o555)
result={'native_task_root':str(task),'source_root':str(source),'custody_root':str(custody),'source_sha':git('rev-parse','HEAD'),'source_tree':git('rev-parse','HEAD^{tree}'),'git_clean':True,'source_copy_method':'NEW_TASK_REPO_READ_ONLY_OBJECT_ALTERNATES_AND_SNAPSHOT_TAGS','shared_source_index_modified':False,'global_git_configuration_modified':False,'production_operation':False}
Path('/mnt/c/Temp/aci0335-native-prepare-result.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
