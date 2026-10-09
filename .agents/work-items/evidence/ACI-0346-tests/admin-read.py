exec(open('C:/Temp/aci0344-github-readonly.py',encoding='utf-8').read().split("status,repo=get('')")[0])
wt=Path('C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System');ep='.agents/work-items/evidence/ACI-0346-';published='b1311178a5c39b30ecafd990f5552f25ad7060b7';expected_main='1c9522e60d0894de447ddf71324cc75f0e9a301c'
calls=[]
def read_api(path):
 assert path==''or path.startswith('/');req=urllib.request.Request(api+path,method='GET',headers={'Accept':'application/vnd.github+json','User-Agent':'clinic-aci0346-authorized-admin-preflight','Authorization':'Bearer '+cred['password'],'X-GitHub-Api-Version':'2022-11-28'})
 try:
  with opener.open(req,timeout=25)as r:data=json.load(r);status=r.status;classification='ACCESSIBLE'
 except urllib.error.HTTPError as e:
  status=e.code;raw=e.read(65536)
  try:d=json.loads(raw);m=str(d.get('message','')).casefold()
  except Exception:m=''
  if status==403 and 'upgrade'in m and ('github pro'in m or'github team'in m)and('public'in m):classification='PRIVATE_REPO_PROTECTION_PLAN_UNAVAILABLE'
  elif status==403 and 'resource not accessible'in m:classification='TOKEN_PERMISSION_RESTRICTED'
  elif status==403 and ('rate limit'in m or 'rate_limit'in m):classification='API_RATE_LIMIT'
  elif status==404:classification='NOT_FOUND_OR_NOT_ACCESSIBLE'
  else:classification='UNCLASSIFIED_HTTP_'+str(status)
  data=None;del raw;del m
 calls.append({'method':'GET','url':api+path,'http_status':status,'classification':classification,'error_body_saved':False});return status,data,classification
s,repo,_=read_api('');assert s==200
permissions={k:bool(repo.get('permissions',{}).get(k))for k in ['admin','maintain','push','triage','pull']};config={k:repo.get(k)for k in ['private','default_branch','allow_merge_commit','allow_squash_merge','allow_rebase_merge','allow_auto_merge','delete_branch_on_merge']}
s,b,_=read_api('/branches/main');assert s==200 and b['commit']['sha']==expected_main,'MAIN_CHANGED_RESTART';assert repo['private']and repo['default_branch']=='main'
ps,p,pc=read_api('/branches/main/protection');rs,r,rc=read_api('/rules/branches/main');ss,sets,sc=read_api('/rulesets?includes_parents=true&per_page=100');assert sets is None or len(sets)<100,'RULESETS_INCOMPLETE'
rulesets=[]
if sets is not None:
 for x in sets:
  ds,detail,dc=read_api('/rulesets/'+str(x['id']));rulesets.append({'id':x['id'],'name':x.get('name'),'source_type':x.get('source_type'),'enforcement':x.get('enforcement'),'detail_http':ds,'detail_classification':dc,'conditions':None if detail is None else detail.get('conditions'),'rules':None if detail is None else detail.get('rules'),'bypass_actor_count':None if detail is None else len(detail.get('bypass_actors',[]))})
s,pr,_=read_api('/pulls/3');assert s==200 and pr['head']['sha']==published and pr['base']['ref']=='main'and pr['base']['sha']==expected_main and pr['draft']and pr['state']=='open'and not pr.get('merged'),'PR_CHANGED_RESTART'
s,c,_=read_api('/commits/'+published+'/check-runs?per_page=100');assert s==200 and c['total_count']<100;checks=[{k:x.get(k)for k in ['id','name','head_sha','status','conclusion']}for x in c['check_runs']];cc={x['name']:x for x in checks};assert all(cc[k]['head_sha']==published and cc[k]['conclusion']=='success'and cc[k]['status']=='completed'for k in ['agent-governance','immutable-release-gates'])
s,reviews,_=read_api('/pulls/3/reviews?per_page=100');assert s==200 and len(reviews)<100;review_counts={k:sum(x['state']==k for x in reviews)for k in ['APPROVED','CHANGES_REQUESTED','COMMENTED','DISMISSED','PENDING']}
s,h,_=read_api('/git/ref/heads/codex/aci0344-remote-ci-integration-preflight');assert s==200 and h['object']['sha']==published
tagplan=json.loads((wt/'.agents/work-items/evidence/ACI-0344-publication-plan.json').read_text(encoding='utf-8'));tag_reads=[]
for x in tagplan['required_frozen_refs']:
 s,rr,_=read_api('/git/ref/'+x['ref'].removeprefix('refs/'));assert s==200 and rr['object']['sha']==x['commit_sha'],'REMOTE_FROZEN_REF_DRIFT';tag_reads.append({'ref':x['ref'],'raw_object_sha':rr['object']['sha'],'object_type':rr['object']['type'],'exact_match':True})
s,end,_=read_api('/branches/main');assert s==200 and end['commit']['sha']==expected_main,'MAIN_CHANGED_DURING_READ'
result={'work_item_id':'ACI-0346','observation_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'repository':repository,'repository_configuration':config,'credential_effective_repo_permissions':permissions,'main_sha':expected_main,'main_head_stable':True,'branch_protected_advertised':b['protected'],'branch_protection':{'http_status':ps,'classification':pc,'value':None if p is None else{k:p.get(k)for k in ['required_status_checks','required_pull_request_reviews','enforce_admins','required_linear_history','allow_force_pushes','allow_deletions']}},'branch_rules':{'http_status':rs,'classification':rc,'value':r},'rulesets':{'http_status':ss,'classification':sc,'complete':sets is not None,'items':rulesets},'PR':{'number':3,'url':link(pr['html_url']),'head_sha':published,'base_sha':expected_main,'draft':True,'state':'open','merged':False,'auto_merge':pr.get('auto_merge'),'mergeable':pr.get('mergeable'),'mergeable_state':pr.get('mergeable_state'),'maintainer_can_modify':pr['maintainer_can_modify'],'review_counts':review_counts},'checks':checks,'freeze_refs':tag_reads,'requests':calls,'raw_error_body_or_headers_saved':False,'secret_saved':False,'all_GET':True,'remote_mutated':False,'ci_triggered':False,'merge':False,'protection_modified':False,'private_visibility_unchanged':True,'production':'GO_LIVE_WITHHELD'};(wt/(ep+'admin-snapshot.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');Path('C:/Temp/aci0346-admin-snapshot.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'permissions':permissions,'protection':[ps,pc],'rules':[rs,rc],'rulesets':[ss,sc],'PR_draft':True,'checks':[{k:x[k]for k in ['name','status','conclusion']}for x in checks],'exact_frozen_refs':27,'main_stable':True,'all_GET':True},ensure_ascii=False))
