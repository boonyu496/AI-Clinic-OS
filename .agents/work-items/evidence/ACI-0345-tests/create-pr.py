exec(open('C:/Temp/aci0344-github-readonly.py',encoding='utf-8').read().split("status,repo=get('')")[0])
ep='.agents/work-items/evidence/ACI-0345-';wt=Path('C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System');accepted='b1311178a5c39b30ecafd990f5552f25ad7060b7';branch='codex/aci0344-remote-ci-integration-preflight';main='1c9522e60d0894de447ddf71324cc75f0e9a301c'
s,b=get('/branches/main');assert s==200 and b['commit']['sha']==main,'BASE_CHANGED_BEFORE_PR'
s,h=get('/git/ref/heads/'+branch);assert s==200 and h['object']['sha']==accepted,'PUBLICATION_BRANCH_DRIFT'
s,prs=get('/pulls?state=open&head='+urllib.parse.quote('boonyu496:'+branch,safe='')+'&base=main&per_page=100');assert s==200 and len(prs)<100
if prs:
 assert len(prs)==1;pr=prs[0];created=False
else:
 payload={'title':'纳入已签收集成源码与精确历史范围，建立真实 CI 验证基线','body':Path('C:/Temp/aci0345-pr-body.md').read_text(encoding='utf-8'),'head':branch,'base':'main','draft':True,'maintainer_can_modify':False}
 req=urllib.request.Request(api+'/pulls',data=json.dumps(payload,ensure_ascii=False).encode(),method='POST',headers={'Accept':'application/vnd.github+json','User-Agent':'clinic-authorized-aci0345-controlled-pr','Authorization':'Bearer '+cred['password'],'X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'})
 try:
  with opener.open(req,timeout=30)as r:pr=json.load(r);s=r.status
 except urllib.error.HTTPError as e:s=e.code;pr=None
 calls.append({'method':'POST','url':api+'/pulls','http_status':s,'error_body_logged':False});assert s==201,'PR_CREATE_HTTP_'+str(s);created=True
assert pr['head']['sha']==accepted and pr['head']['ref']==branch and pr['base']['ref']=='main'and pr['base']['sha']==main and pr['draft']and pr['state']=='open'
result={'repository':repository,'number':pr['number'],'url':link(pr['html_url']),'head_sha':pr['head']['sha'],'head_ref':pr['head']['ref'],'base_sha':pr['base']['sha'],'base_ref':pr['base']['ref'],'draft':pr['draft'],'state':pr['state'],'created':created,'maintainer_can_modify':pr['maintainer_can_modify'],'created_at':pr['created_at'],'requests':calls,'connector_fallback':'GitHub connector USER_NOT_LOGGED_IN; existing managed Git credential used in memory for fixed repository REST only.','merge':False,'deploy':False,'secret_saved':False};assert result['url'];(wt/(ep+'pr-result.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');(wt/(ep+'pr-body.md')).write_bytes(Path('C:/Temp/aci0345-pr-body.md').read_bytes());print(json.dumps(result,ensure_ascii=False))
