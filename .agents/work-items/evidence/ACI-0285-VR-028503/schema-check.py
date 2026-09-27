import json,sys,pathlib
from jsonschema import Draft202012Validator
root=pathlib.Path.cwd()
pairs=[('ACI-0285.json','work-item.schema.json'),('agent-outputs/ACI-0285.json','agent-output.schema.json'),('task-requests/ACI-0285.json','task-request.schema.json')]
result=[]
for f,s in pairs:
    schema=json.loads((root/'.agents/schemas'/s).read_text(encoding='utf8'))
    obj=json.loads((root/'.agents/work-items'/f).read_text(encoding='utf8'))
    errors=[{'path':'/'.join(map(str,e.path)),'message':e.message} for e in Draft202012Validator(schema).iter_errors(obj)]
    result.append({'file':f,'schema':s,'status':'FAIL' if errors else 'PASS','errors':errors})
target=pathlib.Path(__file__).parent/(sys.argv[1] if len(sys.argv)>1 else 'candidate-schema.json')
target.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps([{'file':r['file'],'errors':len(r['errors'])} for r in result]))
sys.exit(1 if any(r['errors'] for r in result) else 0)
