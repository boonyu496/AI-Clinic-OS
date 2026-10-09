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
