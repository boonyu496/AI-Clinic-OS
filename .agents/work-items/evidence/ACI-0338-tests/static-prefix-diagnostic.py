from pathlib import Path
import subprocess,json,time,hashlib,os
task=Path('/var/tmp/clinic-aci0338-main-diagnosis');assert not task.exists();task.mkdir(mode=0o755);source=task/'source';source.mkdir()
def git(*a):return subprocess.check_output(['git','-C',str(source),*a],stderr=subprocess.STDOUT).decode().strip()
git('init');(source/'.git/objects/info/alternates').write_text('/mnt/d/chengxu/Clinic Management System/.git/objects\n');sha='1c9522e60d0894de447ddf71324cc75f0e9a301c';git('checkout','--detach',sha);assert not git('status','--porcelain')
package=json.loads((source/'package.json').read_text());node='/mnt/c/Temp/aci0332-runtime/node-v22.14.0-linux-x64/bin/node'
commands=['validate:agent-governance','validate:work-items','validate:handoffs']
results=[]
for name in commands:
 command=package['scripts'][name];assert command.startswith('node .agents/scripts/')and '&&'not in command
 script=command.split()[1];content=(source/script).read_text();assert 'node:child_process'not in content and 'fetch('not in content
 start=time.monotonic();p=subprocess.run([node,script],cwd=source,capture_output=True,text=True,timeout=60)
 results.append({'script_name':name,'command':[node,script],'exit_code':p.returncode,'elapsed_seconds':round(time.monotonic()-start,3),'output':p.stdout+p.stderr})
 if p.returncode:break
report={'observed_remote_main_sha':sha,'source_tree':git('rev-parse','HEAD^{tree}'),'source_root':str(source),'git_clean_before_after':not git('status','--porcelain'),'node_version':subprocess.check_output([node,'--version']).decode().strip(),'remote_verify_command':package['scripts']['verify'],'safe_prefix_commands':results,'full_verify_executed':False,'build_executed':False,'remote_mutated':False,'production_accessed':False}
Path('/mnt/c/Temp/aci0338-static-diagnosis.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');print(json.dumps(report,ensure_ascii=False))
