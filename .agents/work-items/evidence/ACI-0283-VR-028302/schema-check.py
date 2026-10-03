import json,pathlib,jsonschema,sys
root=pathlib.Path('/mnt/c/Temp/aci0283-r2-20260927/snapshot')
names=[('work-item','.agents/work-items/ACI-0283.json'),('task-request','.agents/work-items/task-requests/ACI-0283.json'),('agent-output','.agents/work-items/agent-outputs/ACI-0283.json')]
results=[]
for name,rel in names:
    sp=root/f'.agents/schemas/{name}.schema.json'
    if not sp.exists():results.append({'file':rel,'status':'NOT_RUN','reason':'No standalone schema '+str(sp)});continue
    schema=json.loads(sp.read_text());obj=json.loads((root/rel).read_text())
    errors=[{'path':'/'+('/'.join(map(str,e.absolute_path))),'schemaPath':'/'+('/'.join(map(str,e.absolute_schema_path))),'message':e.message} for e in jsonschema.Draft202012Validator(schema,format_checker=jsonschema.FormatChecker()).iter_errors(obj)]
    results.append({'file':rel,'status':'FAIL' if errors else 'PASS','errors':errors})
print(json.dumps(results,indent=2))
sys.exit(1 if any(r['status']=='FAIL' for r in results) else 0)
