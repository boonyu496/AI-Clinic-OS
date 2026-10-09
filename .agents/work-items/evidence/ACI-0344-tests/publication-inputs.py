exec(open('C:/Temp/aci0344-github-readonly.py',encoding='utf-8').read().split("status,repo=get('')")[0])
snap=json.loads(Path('C:/Temp/aci0344-github-snapshot.json').read_text(encoding='utf-8'));rows=[];complete=False
for page in range(1,21):
 status,data=get(f'/tags?per_page=100&page={page}')
 if status!=200:break
 rows.extend({'name':x['name'],'commit_sha':x['commit']['sha']}for x in data)
 if len(data)<100:complete=True;break
branch='codex/aci0344-remote-ci-integration-preflight';bs,b=get('/git/ref/heads/'+branch);end_status,end=get('/branches/'+snap['default_branch']);assert end_status==200 and end['commit']['sha']==snap['head_sha'],'MAIN_CHANGED_RESTART_PREFLIGHT'
result={'repository':repository,'observation_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'main_sha':end['commit']['sha'],'all_remote_tags_read':complete,'tags':rows,'planned_branch':branch,'planned_branch_http_status':bs,'planned_branch_sha':None if b is None else b['object']['sha'],'requests':calls,'all_get':True,'remote_mutated':False,'ci_triggered':False,'secret_saved':False}
Path('C:/Temp/aci0344-publication-inputs.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'tags_complete':complete,'tags':len(rows),'target_branch_status':bs,'main_stable':True,'all_get':True}))
