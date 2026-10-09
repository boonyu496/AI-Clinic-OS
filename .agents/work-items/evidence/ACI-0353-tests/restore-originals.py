from pathlib import Path
import json,hashlib,subprocess
r=Path.cwd();H=lambda b:hashlib.sha256(b).hexdigest();ep='.agents/work-items/evidence/ACI-0353-'
a=json.loads((r/(ep+'authority-archive-index.json')).read_text());c=json.loads((r/(ep+'custody-index.json')).read_text())
for x in a['entries']:
 b=(r/x['archive_ref']['uri'][7:]).read_bytes();assert H(b)==x['archive_ref']['integrity_sha256']==x['original_ref']['integrity_sha256'];assert b==subprocess.check_output(['git','cat-file','blob',x['git_blob_id']])
for p,x in c['original_refs'].items():
 b=(r/(c['evidence_root']+'/'+p)).read_bytes();assert H(b)==x['raw_sha256'];assert b==subprocess.check_output(['git','cat-file','blob',x['git_blob_id']])
for x in c['frozen_work_items']:
 b=(r/(c['evidence_root']+'/'+x['work_item_ref']['uri'][7:])).read_bytes();assert H(b)==x['work_item_ref']['integrity_sha256'];assert b==subprocess.check_output(['git','show',x['candidate_sha']+':.agents/work-items/'+x['work_item_id']+'.json'])
print(json.dumps({'result':'PASS','authority_edges':len(a['entries']),'custody_originals':len(c['original_refs']),'reviewed_work_items':len(c['frozen_work_items']),'alternates':False}))
