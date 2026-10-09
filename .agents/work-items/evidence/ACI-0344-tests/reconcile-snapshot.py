from pathlib import Path
import json,subprocess,sys,re

# Offline replay: no credential lookup, network or remote mutation.
snapshot=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
assert snapshot['snapshot_head_stable']and not snapshot['remote_tree_truncated']
assert snapshot['head_sha']==snapshot['end_head_sha']and re.fullmatch('[a-f0-9]{40}',snapshot['head_sha'])
assert len({x['path']for x in snapshot['remote_code_blobs']})==len(snapshot['remote_code_blobs'])
assert all(re.fullmatch('[a-f0-9]{40}',x['sha'])for x in snapshot['remote_code_blobs'])
source='c6204ff88028dda29aaebffa38bfb30507bda3fa'
entries=subprocess.check_output(['git','ls-tree','-rz',source]).split(b'\0')
local={}
for item in entries:
 if not item:continue
 meta,p=item.split(b'\t',1);mode,kind,oid=meta.decode().split();p=p.decode()
 if kind=='blob':local[p]=oid
remote={x['path']:x['sha']for x in snapshot['remote_code_blobs']}
def business(p):return p.startswith(('apps/','packages/','services/'))or p=='pnpm-lock.yaml'
def control(p):return p.startswith(('.agents/scripts/','.agents/schemas/','infra/','.github/'))or p=='package.json'
def compare(kind):
 paths=sorted(p for p in local if kind(p))
 rows=[{'path':p,'accepted_git_blob':local[p],'remote_git_blob':remote.get(p),'status':'MISSING_REMOTE'if p not in remote else'BYTE_IDENTICAL'if local[p]==remote[p]else'DIFFERENT_BYTES'}for p in paths]
 return {'required_paths':len(rows),'same':sum(x['status']=='BYTE_IDENTICAL'for x in rows),'missing':sum(x['status']=='MISSING_REMOTE'for x in rows),'changed':sum(x['status']=='DIFFERENT_BYTES'for x in rows),'additional_remote_paths':[p for p in sorted(remote)if kind(p)and p not in local],'rows':rows}
b=compare(business);c=compare(control);assert b['required_paths']==875 and c['required_paths']==163
expected_workflow='.github/workflows/immutable-release.yml'
result={'work_item_id':'ACI-0344','result':'READ_ONLY_REMOTE_RECONCILIATION_COMPLETE_RELEASE_BLOCKED','repository':snapshot['repository'],'observation_utc':snapshot['observation_utc'],'accepted_source_sha':source,'remote_default_branch':snapshot['default_branch'],'remote_head_sha':snapshot['head_sha'],'head_stable':True,'business':b,'controls':c,'accepted_source_access':snapshot['accepted_source_access'],'accepted_source_ci_proven':False,'immutable_release_workflow_present_in_remote_tree':expected_workflow in remote,'immutable_release_workflow_registered':any(x['path']==expected_workflow for x in snapshot['workflows']['items']),'head_checks':snapshot['head_checks'],'recent_runs':snapshot['recent_runs'],'branch_protected_advertised':snapshot['branch_protected_advertised'],'branch_protection_http':snapshot['branch_protection']['http_status'],'branch_rules_http':snapshot['branch_rules']['http_status'],'protection_enforcement_verified':snapshot['branch_protection']['http_status']==200,'protection_api_access_failure_is_not_no_protection_proof':True,'ci_triggered':False,'remote_mutated':False,'secret_saved':False,'no_build':True,'no_deploy':True,'production':'GO_LIVE_WITHHELD','next_actions':['Diagnose the remote head CI failure at its exact SHA using only safe static checks; do not weaken tests or auto-trigger CI','Prepare a governed protected integration successor of the accepted source with scoped permission before push/PR/merge','Install/require the reviewed immutable release job and actual branch protection only under specific authorized changes; API403 remains unverified','Run required CI for the exact integrated candidate before source publication acceptance; old-head CI is not new-source evidence','Keep real clinical sources/B1 tasks/configuration/signature/backup/runtime gates separate']}
Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'remote_head':snapshot['head_sha'],'business':{k:b[k]for k in ['required_paths','same','missing','changed']},'controls':{k:c[k]for k in ['required_paths','same','missing','changed']},'release_workflow_present':result['immutable_release_workflow_present_in_remote_tree'],'protection_enforcement_verified':result['protection_enforcement_verified']},ensure_ascii=False))
