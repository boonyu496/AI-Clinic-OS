from pathlib import Path
import json,subprocess,os,urllib.request,urllib.error

snapshot=json.loads(Path('C:/Temp/aci0337-github-snapshot.json').read_text(encoding='utf-8'))
runs=[x for x in snapshot['recent_runs']['items']if x['head_sha']==snapshot['head_sha']]
assert runs;run_id=runs[0]['id'];assert isinstance(run_id,int)
ctx=os.environ.copy();ctx['GIT_TERMINAL_PROMPT']='0';ctx['GCM_INTERACTIVE']='never'
p=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',capture_output=True,text=True,env=ctx,timeout=20)
cred=dict(x.split('=',1)for x in p.stdout.splitlines()if '='in x);assert p.returncode==0 and cred.get('password')
url=f'https://api.github.com/repos/boonyu496/AI-Clinic-OS/actions/runs/{run_id}/jobs?per_page=100'
req=urllib.request.Request(url,method='GET',headers={'Accept':'application/vnd.github+json','User-Agent':'clinic-controlled-readonly-source-ci','Authorization':'Bearer '+cred['password']})
try:
 with urllib.request.urlopen(req,timeout=20)as r:data=json.load(r);status=r.status
 jobs=[{'id':j['id'],'name':j['name'],'head_sha':j['head_sha'],'status':j['status'],'conclusion':j['conclusion'],'steps':[{k:s.get(k)for k in ['name','status','conclusion','number']}for s in j.get('steps',[])]}for j in data['jobs']]
except urllib.error.HTTPError as e:status=e.code;jobs=[]
result={'method':'GET','url':url,'http_status':status,'run_id':run_id,'head_sha':snapshot['head_sha'],'jobs':jobs,'ci_logs_downloaded':False,'secrets_saved':False,'remote_mutated':False}
Path('C:/Temp/aci0337-jobs-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'run_id':run_id,'http_status':status,'jobs':jobs},ensure_ascii=False))
