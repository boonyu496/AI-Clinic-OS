const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto'),path=require('node:path');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const out=process.argv[2] || 'candidate-audit.json';
const roots=['.agents/work-items/ACI-0285.json','.agents/work-items/task-requests/ACI-0285.json','.agents/work-items/agent-outputs/ACI-0285.json'];
const results=[];
for(const file of roots){const b=fs.readFileSync(file),o=JSON.parse(b),x={...o};delete x.integrity_sha256;results.push({file,kind:'self',declared:o.integrity_sha256??null,actual:sha(JSON.stringify(x)),status:o.integrity_sha256===sha(JSON.stringify(x))?'PASS':'FAIL'});function walk(v,p){if(!v||typeof v!=='object')return;if(v.uri?.startsWith('repo://')){const f=v.uri.slice(7),exists=fs.existsSync(f),actual=exists?sha(fs.readFileSync(f)):null;results.push({file,at:p,kind:'reference',target:f,declared:v.integrity_sha256??null,actual,status:!exists?'MISSING':v.integrity_sha256===actual?'PASS':'FAIL'});}for(const [k,x]of Object.entries(v))walk(x,p+'/'+k);}walk(o,'');}
const binding=JSON.parse(fs.readFileSync(path.join(__dirname,'original-candidate-binding.json')));
const git=(...args)=>cp.execFileSync('git',args,{encoding:'utf8'}).trim();
const record={candidate:git('rev-parse','HEAD'),immediate_parent:git('rev-parse','HEAD^'),claimed_parent:binding.parent,baseline:binding.parent,initial_clean_status:git('status','--porcelain','--untracked-files=no'),results};
fs.writeFileSync(path.join(__dirname,out),JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify({output:out,fail:results.filter(x=>x.status!=='PASS').length,checks:results.length}));
