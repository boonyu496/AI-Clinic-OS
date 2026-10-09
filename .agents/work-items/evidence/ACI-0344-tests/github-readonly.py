from pathlib import Path
import subprocess,os,urllib.request,urllib.error,urllib.parse,json,datetime,re,hashlib

# Existing Git credential helper -> memory only -> fixed HTTPS GET allowlist.
# Never print/save a credential, request headers, API error body or CI logs.
repository='boonyu496/AI-Clinic-OS';api='https://api.github.com/repos/'+repository
ctx=os.environ.copy();ctx['GIT_TERMINAL_PROMPT']='0';ctx['GCM_INTERACTIVE']='never'
p=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',capture_output=True,text=True,env=ctx,timeout=20)
cred=dict(line.split('=',1)for line in p.stdout.splitlines()if '='in line)
if p.returncode or not cred.get('password'):raise RuntimeError('EXISTING_MANAGED_READ_CREDENTIAL_UNAVAILABLE')
class FixedRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  u=urllib.parse.urlparse(newurl)
  if u.scheme!='https'or u.hostname!='api.github.com'or not u.path.startswith('/repos/'+repository+'/'):raise RuntimeError('READ_REDIRECT_REJECTED')
  return super().redirect_request(req,fp,code,msg,headers,newurl)
opener=urllib.request.build_opener(FixedRedirect())
calls=[]
def get(path):
 assert path==''or path.startswith('/');url=api+path
 req=urllib.request.Request(url,method='GET',headers={'Accept':'application/vnd.github+json','User-Agent':'clinic-controlled-readonly-source-ci','Authorization':'Bearer '+cred['password'],'X-GitHub-Api-Version':'2022-11-28'})
 try:
  with opener.open(req,timeout=20)as r:d=json.load(r);status=r.status
 except urllib.error.HTTPError as e:d=None;status=e.code
 calls.append({'method':'GET','url':url,'http_status':status,'error_body_logged':False});return status,d
def link(value):
 if not isinstance(value,str)or not value.startswith('https://github.com/'+repository+'/'):return None
 u=urllib.parse.urlparse(value);return urllib.parse.urlunparse((u.scheme,u.netloc,u.path,'','',''))
status,repo=get('');assert status==200,'REMOTE_REPO_READ_FAILED'
branch=repo['default_branch'];assert isinstance(branch,str)and re.fullmatch('[A-Za-z0-9_./-]+',branch)
status,b=get('/branches/'+urllib.parse.quote(branch,safe=''));assert status==200
head=b['commit']['sha'];assert re.fullmatch('[a-f0-9]{40}',head)
status,t=get('/git/trees/'+head+'?recursive=1');assert status==200 and not t['truncated'],'FULL_REMOTE_TREE_NOT_AVAILABLE'
rows=[{'path':x['path'],'type':x['type'],'sha':x['sha'],'mode':x['mode']}for x in t['tree']if x['type']=='blob'and(x['path'].startswith(('apps/','packages/','services/','.agents/scripts/','.agents/schemas/','infra/','.github/'))or x['path']in ('pnpm-lock.yaml','package.json'))]
wf_status,w=get('/actions/workflows?per_page=100')
workflows=[]if w is None else [{k:x.get(k)for k in ['id','name','path','state']}for x in w['workflows']]
run_status,r=get('/actions/runs?branch='+urllib.parse.quote(branch,safe='')+'&per_page=30')
runs=[]if r is None else [{**{k:x.get(k)for k in ['id','name','path','head_sha','status','conclusion','event','created_at','updated_at']},'html_url':link(x.get('html_url'))}for x in r['workflow_runs']]
check_status,c=get('/commits/'+head+'/check-runs?per_page=100')
checks=[]if c is None else [{**{k:x.get(k)for k in ['id','name','head_sha','status','conclusion','started_at','completed_at']},'html_url':link(x.get('html_url'))}for x in c['check_runs']]
status_status,s=get('/commits/'+head+'/status')
combined_status=None if s is None else {'sha':s['sha'],'state':s['state'],'total_count':s['total_count'],'statuses':[{'context':x['context'],'state':x['state']}for x in s['statuses']]}
protection_status,pr=get('/branches/'+urllib.parse.quote(branch,safe='')+'/protection')
protection=None if pr is None else {'required_status_checks':pr.get('required_status_checks'),'required_pull_request_reviews':pr.get('required_pull_request_reviews'),'enforce_admins':pr.get('enforce_admins'),'required_linear_history':pr.get('required_linear_history'),'allow_force_pushes':pr.get('allow_force_pushes'),'allow_deletions':pr.get('allow_deletions')}
rules_status,ru=get('/rules/branches/'+urllib.parse.quote(branch,safe=''))
rules=None if ru is None else [{'type':x.get('type'),'parameters':x.get('parameters')}for x in ru]
accepted='c6204ff88028dda29aaebffa38bfb30507bda3fa'
accepted_status,ac=get('/commits/'+accepted)
accepted_reachability={'http_status':accepted_status,'commit':None if ac is None else ac.get('sha'),'interpretation':'ACCESSIBLE'if ac else'NOT_ACCESSIBLE_VIA_AUTHORIZED_API_NOT_PROOF_OF_PUBLIC_HISTORY_ABSENCE'}
accepted_checks=None
if ac:
 rc,rs=get('/commits/'+accepted+'/check-runs?per_page=100');accepted_checks={'http_status':rc,'checks':[]if rs is None else[{k:x.get(k)for k in ['name','head_sha','status','conclusion']}for x in rs['check_runs']]}
end_status,end=get('/branches/'+urllib.parse.quote(branch,safe=''));assert end_status==200
result={'repository':repository,'observation_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'private':repo['private'],'default_branch':branch,'head_sha':head,'end_head_sha':end['commit']['sha'],'snapshot_head_stable':head==end['commit']['sha'],'branch_protected_advertised':b['protected'],'remote_tree_truncated':False,'remote_code_blobs':rows,'workflows':{'http_status':wf_status,'items':workflows},'recent_runs':{'http_status':run_status,'items':runs},'head_checks':{'http_status':check_status,'items':checks},'head_combined_status':{'http_status':status_status,'value':combined_status},'branch_protection':{'http_status':protection_status,'value':protection},'branch_rules':{'http_status':rules_status,'value':rules},'accepted_source_access':accepted_reachability,'accepted_source_checks':accepted_checks,'requests':calls,'all_github_requests_get':True,'ci_triggered':False,'remote_mutated':False,'secret_values_saved_or_logged':False,'ci_logs_downloaded':False,'provider_patient_db_accessed':False}
dest=Path('C:/Temp/aci0344-github-snapshot.json');dest.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'repository':repository,'default_branch':branch,'head_sha':head,'stable':result['snapshot_head_stable'],'code_blobs':len(rows),'workflow_count':len(workflows),'recent_runs':len(runs),'protection_http_status':protection_status,'rules_http_status':rules_status,'accepted_source_http_status':accepted_status,'requests':len(calls),'all_get':True,'secrets_saved':False},ensure_ascii=False))
