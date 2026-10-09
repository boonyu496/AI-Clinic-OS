from pathlib import Path
import json, hashlib, subprocess, datetime, copy
root=Path('D:/chengxu/Clinic Management System')
wt=Path('C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System')
wp='.agents/work-items/'
ep=wp+'evidence/ACI-0341-'
base='c37fdf8a78093b121a34709ef151243783037fa7'
now=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()
H=lambda b:hashlib.sha256(b).hexdigest()
def read(r,p):return json.loads((r/p).read_text(encoding='utf-8-sig'))
def write(r,p,d):
 f=r/p;f.parent.mkdir(parents=True,exist_ok=True)
 if isinstance(d,bytes):f.write_bytes(d)
 else:f.write_text(d if isinstance(d,str) else json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
def seal(d):
 d=copy.deepcopy(d);d.pop('integrity_sha256',None);d['integrity_sha256']=H(json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode());return d
def ref(r,p):return {'uri':'repo://'+p,'integrity_sha256':H((r/p).read_bytes())}
def git(*a,r=wt):return subprocess.check_output(['git',*a],cwd=r)
def blobmap(sha):return {x.split(b'\t',1)[1].decode():x.split(b'\t',1)[0].split()[2].decode() for x in git('ls-tree','-rz',sha).split(b'\0') if x}
def blob(sha,p):return git('cat-file','blob',blobmap(sha)[p])
