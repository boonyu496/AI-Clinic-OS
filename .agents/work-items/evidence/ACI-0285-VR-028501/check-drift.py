import pathlib,json,hashlib,datetime,subprocess
root=pathlib.Path.cwd(); e=root/'.agents/work-items/evidence/ACI-0285-VR-028501'; snap=pathlib.Path('C:/Temp/clinic-aci0285-vr028501-frozen')
manifest=json.loads((e/'input-manifest.json').read_text()); changes=[]
for f in manifest['files']:
 p=root/f['path']
 if f['path']=='AI-ONDUTY.md':continue
 if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest()!=f['sha256']: changes.append(f['path'])
(e/'input-drift.json').write_text(json.dumps({'changed_since_freeze':changes,'candidate_business_inputs_unchanged':not changes},indent=2)+'\n')
# Preserve exact production bytes referenced by the review; these are not repaired code.
for prefix in ['services/integration/src/','services/integration/migrations/','packages/']:
 for f in manifest['files']:
  if f['path'].startswith(prefix):
   src=snap/f['path'];dst=e/'frozen-sources'/f['path'];dst.parent.mkdir(parents=True,exist_ok=True);dst.write_bytes(src.read_bytes())
print(json.dumps({'input_drift':changes,'frozen_sources':'preserved'}))
