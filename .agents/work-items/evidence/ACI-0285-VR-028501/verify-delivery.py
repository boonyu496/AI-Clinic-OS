import pathlib,json,hashlib,jsonschema,zipfile
root=pathlib.Path.cwd();e=root/'.agents/work-items/evidence/ACI-0285-VR-028501';p=root/'.agents/work-items/validation-reports/ACI-0285-VR-028501.json';r=json.loads(p.read_text());schema=json.loads((root/'.agents/schemas/validation-report.schema.json').read_text());jsonschema.Draft202012Validator(schema,format_checker=jsonschema.FormatChecker()).validate(r)
h=r.pop('integrity_sha256');actual=hashlib.sha256(json.dumps(r,ensure_ascii=False,separators=(',',':')).encode()).hexdigest();assert h==actual
for ref in r['evidence']+[x['evidence_ref'] for x in r['results']]:
 f=root/ref['uri'].removeprefix('repo://');assert hashlib.sha256(f.read_bytes()).hexdigest()==ref['integrity_sha256'],str(f)
m=json.loads((e/'input-manifest.json').read_text());snap=pathlib.Path(m['snapshot'])
with zipfile.ZipFile(e/'frozen-inputs.zip','w',zipfile.ZIP_DEFLATED) as z:
 for f in m['files']:
  p=snap/f['path'];assert hashlib.sha256(p.read_bytes()).hexdigest()==f['sha256'];z.write(p,f['path'])
res={'report_schema':'PASS','report_self_hash':'PASS','all_report_raw_references':'PASS','frozen_archive_input_hashes':'PASS','archived_files':len(m['files']),'archive_raw_sha256':hashlib.sha256((e/'frozen-inputs.zip').read_bytes()).hexdigest()}
(e/'delivery-integrity.json').write_text(json.dumps(res,indent=2)+'\n');print(json.dumps(res))
