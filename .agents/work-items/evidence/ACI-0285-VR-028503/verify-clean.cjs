const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const expected=process.argv[2];if(!expected)throw new Error('Exact SHA argument required');
const git=(...args)=>cp.execFileSync('git',args,{encoding:'utf8'}).trim();
const head=git('rev-parse','HEAD'),initialStatus=git('status','--porcelain');
if(head!==expected||initialStatus)throw new Error('Wrong or dirty checkout');
const all=[];
for(const file of ['.agents/work-items/ACI-0285.json','.agents/work-items/task-requests/ACI-0285.json','.agents/work-items/agent-outputs/ACI-0285.json','.agents/work-items/validation-reports/ACI-0285-VR-028503.json']){
const obj=JSON.parse(fs.readFileSync(file)),x={...obj};delete x.integrity_sha256;
all.push({file,kind:'self',valid:obj.integrity_sha256===sha(JSON.stringify(x))});
function walk(v){if(!v||typeof v!=='object')return;if(v.uri?.startsWith('repo://')){const f=v.uri.slice(7);all.push({file,kind:'reference',target:f,valid:fs.existsSync(f)&&v.integrity_sha256===sha(fs.readFileSync(f))});}for(const x of Object.values(v))walk(x);}walk(obj);
}
const schema=cp.spawnSync('python',['-c',"import json,jsonschema; pairs=[('.agents/work-items/ACI-0285.json','work-item.schema.json'),('.agents/work-items/task-requests/ACI-0285.json','task-request.schema.json'),('.agents/work-items/agent-outputs/ACI-0285.json','agent-output.schema.json'),('.agents/work-items/validation-reports/ACI-0285-VR-028503.json','validation-report.schema.json')]; errors=[(f,e.message) for f,s in pairs for e in jsonschema.Draft202012Validator(json.load(open('.agents/schemas/'+s,encoding='utf8'))).iter_errors(json.load(open(f,encoding='utf8')))]; print(json.dumps(errors)); assert not errors"],{encoding:'utf8'});
const contract=cp.spawnSync('node',['.agents/work-items/evidence/ACI-0285-VR-028503/check-contract.cjs'],{encoding:'utf8'});
const diff=cp.spawnSync('git',['diff','--check','95a897f6',expected],{encoding:'utf8'});
const record={candidate:head,immediate_parent:git('rev-parse','HEAD^'),initial_status:initialStatus,checks:all,checks_passed:all.filter(x=>x.valid).length,checks_failed:all.filter(x=>!x.valid).length,schema_exit:schema.status,schema_output:schema.stdout,contract_exit:contract.status,contract_output:contract.stdout,diff_check_exit:diff.status,final_status:git('status','--porcelain'),evidence_level:'AUTHOR_CLEAN_CHECKOUT_SELF_VERIFICATION_NOT_INDEPENDENT_ACCEPTANCE'};
console.log(JSON.stringify(record,null,2));
if(record.checks_failed||schema.status!==0||contract.status!==0||diff.status!==0||record.final_status)process.exitCode=1;
