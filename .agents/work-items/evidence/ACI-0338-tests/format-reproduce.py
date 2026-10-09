from pathlib import Path
import subprocess,json,hashlib,time
source=Path('/var/tmp/clinic-aci0338-main-diagnosis/source')
node='/mnt/c/Temp/aci0332-runtime/node-v22.14.0-linux-x64/bin/node'
prettier=Path('/mnt/c/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/node_modules/prettier')
def git(*a):return subprocess.check_output(['git','-C',str(source),*a]).decode().strip()
sha='1c9522e60d0894de447ddf71324cc75f0e9a301c'
assert git('rev-parse','HEAD')==sha and not git('status','--porcelain')
pkg=json.loads((source/'package.json').read_text())
assert pkg['scripts']['format:check']=='prettier --check .'
version=json.loads((prettier/'package.json').read_text())['version']
assert version==pkg['devDependencies']['prettier']=='3.9.6'
paths=set(git('ls-tree','-r','--name-only','HEAD').splitlines())
start=time.monotonic()
p=subprocess.run([node,str(prettier/'bin/prettier.cjs'),'--check','.'],cwd=source,capture_output=True,text=True,timeout=180)
warnings=[]
for line in (p.stdout+p.stderr).splitlines():
 if line.startswith('[warn] ') and line[7:].strip() in paths:warnings.append(line[7:].strip())
remote=json.loads(Path('/mnt/c/Temp/aci0338-ci-sanitized-diagnostic.json').read_text())
assert p.returncode==1 and sorted(warnings)==remote['tracked_format_warning_paths']
assert not git('status','--porcelain')
accepted=Path('/var/tmp/clinic-aci0336-offline/source')
same=[];different=[]
for path in warnings:
 b=(source/path).read_bytes();a=(accepted/path).read_bytes() if(accepted/path).is_file() else None
 (same if a==b else different).append(path)
result={'remote_main_sha':sha,'tree':git('rev-parse','HEAD^{tree}'),'source_root':str(source),'command':[node,str(prettier/'bin/prettier.cjs'),'--check','.'],'prettier_version':version,'prettier_cli_sha256':hashlib.sha256((prettier/'bin/prettier.cjs').read_bytes()).hexdigest(),'prettier_version_matches_exact_main':True,'node_version':subprocess.check_output([node,'--version']).decode().strip(),'exit_code':p.returncode,'elapsed_seconds':round(time.monotonic()-start,3),'warning_paths':sorted(warnings),'matches_actual_remote_ci_warning_paths':True,'same_bytes_in_accepted_source':same,'different_bytes_in_accepted_source':different,'git_clean_before_after':True,'raw_ci_log_saved_or_printed':False,'source_modified':False,'full_verify_executed':False,'build_executed':False,'remote_mutated':False,'ci_triggered':False,'production_accessed':False}
Path('/mnt/c/Temp/aci0338-format-reproduction.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(result,ensure_ascii=False))
