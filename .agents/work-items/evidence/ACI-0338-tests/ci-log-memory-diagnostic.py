from pathlib import Path
import subprocess,os,urllib.request,urllib.error,urllib.parse,re,json,hashlib

# Controlled memory-only CI diagnostics. No raw log, redirect URL, headers,
# credential or free-text error/clinical/test output is stored or printed.
sha='1c9522e60d0894de447ddf71324cc75f0e9a301c';job=111342055392
ctx=os.environ.copy();ctx['GIT_TERMINAL_PROMPT']='0';ctx['GCM_INTERACTIVE']='never'
p=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',capture_output=True,text=True,env=ctx,timeout=20)
cred=dict(x.split('=',1)for x in p.stdout.splitlines()if '='in x);assert p.returncode==0 and cred.get('password')
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
opener=urllib.request.build_opener(NoRedirect())
url=f'https://api.github.com/repos/boonyu496/AI-Clinic-OS/actions/jobs/{job}/logs'
req=urllib.request.Request(url,method='GET',headers={'Accept':'application/vnd.github+json','User-Agent':'clinic-controlled-memory-only-ci-diagnostic','Authorization':'Bearer '+cred['password']})
try:
 with opener.open(req,timeout=20)as r:body=r.read(10*1024*1024+1);status=r.status
except urllib.error.HTTPError as e:
 status=e.code
 if status not in (301,302,303,307,308):raise RuntimeError('CI_LOG_READ_HTTP_'+str(status))
 location=e.headers.get('Location','');u=urllib.parse.urlparse(location)
 assert u.scheme=='https'and(u.hostname.endswith('.blob.core.windows.net')or u.hostname.endswith('.actions.githubusercontent.com')),'LOG_HOST_NOT_ALLOWED'
 # Authorization deliberately does not travel to the signed storage URL.
 with opener.open(urllib.request.Request(location,method='GET',headers={'User-Agent':'clinic-controlled-memory-only-ci-diagnostic'}),timeout=20)as r:body=r.read(10*1024*1024+1);status=r.status
assert status==200 and len(body)<=10*1024*1024,'LOG_SIZE_OR_READ_REJECTED'
paths=set(subprocess.check_output(['git','ls-tree','-r','--name-only',sha]).decode().splitlines())
script_names=set(json.loads(subprocess.check_output(['git','show',sha+':package.json']))['scripts'])
headers=[];warn_paths=[];exit_codes=[];format_summary=False;dependency_summary=[]
for raw in body.decode('utf-8',errors='replace').splitlines():
 line=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',raw)
 line=re.sub(r'^\d{4}-\d{2}-\d{2}T[^ ]+\s+','',line).strip()
 m=re.match(r'^>\s+([^\s@]+(?:/[^\s@]+)?@[^\s]+)\s+([a-z][a-z0-9:-]*)\s+',line)
 if '> ai-clinic-os'in line:
  for name in script_names:
   if re.search(r'(?:^|\s)'+re.escape(name)+r'(?:\s|$)',line):headers.append({'script':name})
 if '[warn]'in line:
  tail=line.split('[warn]',1)[1].strip()
  if tail in paths and re.fullmatch('[A-Za-z0-9_. /-]+',tail):warn_paths.append(tail)
 if 'Code style issues found'in line:format_summary=True
 m=re.search(r'ELIFECYCLE.*exit code\s+(\d+)',line)
 if m:exit_codes.append(int(m.group(1)))
 m=re.fullmatch(r'(\d+) vulnerabilities? found',line.strip())
 if m:dependency_summary.append({'vulnerabilities_count':int(m.group(1))})
result={'remote_main_sha':sha,'job_id':job,'log_http_status':status,'raw_log_sha256':hashlib.sha256(body).hexdigest(),'raw_log_bytes':len(body),'script_headers':headers,'tracked_format_warning_paths':sorted(set(warn_paths)),'format_style_issue_summary_observed':format_summary,'exit_codes':exit_codes,'dependency_summary':dependency_summary,'raw_log_saved_or_printed':False,'free_text_error_saved_or_printed':False,'signed_download_url_saved_or_printed':False,'credential_saved_or_printed':False,'ci_triggered':False,'remote_mutated':False,'production_accessed':False}
Path('C:/Temp/aci0338-ci-sanitized-diagnostic.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(result,ensure_ascii=False))



