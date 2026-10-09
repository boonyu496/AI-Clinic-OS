exec(open('C:/Temp/aci0341-start.py',encoding='utf-8').read().split("assert '- 状态：FREE'")[0])
import os,re
ep=wp+'evidence/ACI-0345-';auth=read(wt,ep+'publication-authorization.json');accepted=auth['accepted_sha'];branch=auth['head_branch'];assert accepted=='b1311178a5c39b30ecafd990f5552f25ad7060b7'and branch=='codex/aci0344-remote-ci-integration-preflight'
assert '- 状态：ACTIVE'in(root/'AI-ONDUTY.md').read_text(encoding='utf-8-sig')and'- 在岗主体：codex@host'in(root/'AI-ONDUTY.md').read_text(encoding='utf-8-sig');assert git('remote','get-url','origin').decode().strip()=='https://github.com/boonyu496/AI-Clinic-OS.git'
ctx=os.environ.copy();ctx['GIT_TERMINAL_PROMPT']='0';ctx['GCM_INTERACTIVE']='never'
def command(args,timeout=120):
 p=subprocess.run(args,cwd=wt,env=ctx,capture_output=True,text=True,encoding='utf-8',timeout=timeout);return p.returncode,p.stdout+p.stderr
def remote():
 rc,out=command(['git','ls-remote','--refs','origin']);assert rc==0,'REMOTE_REF_READ_FAILED';return dict((p[1],p[0])for x in out.splitlines()if len(p:=x.split())==2)
before=remote();main=before['refs/heads/main'];assert main==read(wt,wp+'evidence/ACI-0344-publication-plan.json')['observed_base_sha'],'REMOTE_MAIN_CHANGED_RESTART_PREFLIGHT';git('merge-base','--is-ancestor',main,accepted)
specs=[];rows=[]
for row in [{'ref':'refs/heads/'+branch,'commit_sha':accepted}]+auth['required_frozen_refs']:
 refname=row['ref'];sha=row['commit_sha'];assert re.fullmatch('[a-f0-9]{40}',sha);assert refname=='refs/heads/'+branch or refname.startswith('refs/tags/freeze/');object_type=git('cat-file','-t',sha).decode().strip();assert object_type=='commit'or(refname.startswith('refs/tags/')and object_type=='tag');peeled=git('rev-parse',sha+'^{commit}').decode().strip();assert refname not in before or before[refname]==sha,'REMOTE_REF_COLLISION '+refname
 if refname.startswith('refs/tags/'):assert git('rev-parse',refname).decode().strip()==sha,'LOCAL_FROZEN_TAG_DRIFT'
 rows.append({'ref':refname,'expected_sha':sha,'object_type':object_type,'peeled_commit_sha':peeled,'before':before.get(refname),'action':'KEEP_EXISTING_IDENTICAL'if refname in before else'CREATE_MISSING_IMMUTABLE_REF'})
 if refname not in before:specs.append(sha+':'+refname)
assert len(rows)==28 and not any('main'in x.rsplit(':',1)[1]for x in specs)
pre=seal({'work_item_id':'ACI-0345','accepted_sha':accepted,'actual_main':main,'main_ancestor':True,'publication_refs':rows,'atomic':True,'force':False,'shared_dirty_source_used':False,'new_345_metadata_pushed':False});write(wt,ep+'publication-preflight.json',pre)
rc,out=command(['git','push','--dry-run','--atomic','origin',*specs]);write(wt,ep+'push-dry-run.txt',out);assert rc==0,'ATOMIC_DRY_RUN_REJECTED_SEE_CONTROLLED_LOG'
assert remote()==before,'REMOTE_REFS_CHANGED_RESTART_PREFLIGHT'
rc,out=command(['git','push','--atomic','origin',*specs],timeout=300);write(wt,ep+'push-execution.txt',out)
after=remote();result={'work_item_id':'ACI-0345','accepted_sha':accepted,'push_exit_code':rc,'main_before':main,'main_after':after.get('refs/heads/main'),'main_unchanged':after.get('refs/heads/main')==main,'refs':[dict(x,after=after.get(x['ref']),exact_match=after.get(x['ref'])==x['expected_sha'])for x in rows],'unrelated_remote_refs_preserved':all(after.get(k)==v for k,v in before.items()),'atomic':True,'forced':False,'new_345_metadata_pushed':False,'remote_mutated':bool(specs),'merge':False,'deploy':False,'secret_saved':False};write(wt,ep+'push-result.json',seal(result));assert rc==0 and result['main_unchanged']and result['unrelated_remote_refs_preserved']and all(x['exact_match']for x in result['refs']),'PUSH_FAILED_OR_REMOTE_BINDING_CONFLICT'
print(json.dumps({'accepted_sha':accepted,'branch':branch,'exact_refs':len(rows),'created_freeze_tags':len(specs)-1,'main_unchanged':True,'push':'PASS','new_metadata_pushed':False}))
