from pathlib import Path
import json,hashlib
root=Path('/var/tmp/clinic-aci0354-restored-local-artifacts');idx=json.loads(Path('/mnt/c/Temp/clinic-aci0354-local-materials/local-artifact-index.json').read_text());H=lambda b:hashlib.sha256(b).hexdigest();wanted=idx['archive']['files']
def actual():return {p.relative_to(root).as_posix():H(p.read_bytes())for p in root.rglob('*')if p.is_file()}
assert actual()==wanted
p=next(root.rglob('*.js'));raw=p.read_bytes();p.write_bytes(raw+b'\n');assert actual()!=wanted;p.write_bytes(raw);assert actual()==wanted
print(json.dumps({'result':'PASS','all_restored_files_match':True,'actual_js_drift_detected':True,'restored_files':len(wanted),'runtime_started':False}))
