const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=process.argv[2];
const h=b=>crypto.createHash('sha256').update(b).digest('hex'),seen=new Set(),refs=[];
function walk(p){if(seen.has(p))return;seen.add(p);const full=path.join(root,p);if(!fs.existsSync(full))return;let o;try{o=JSON.parse(fs.readFileSync(full,'utf8'));}catch{return;}
 function scan(v){if(!v||typeof v!=='object')return;if(v.uri?.startsWith('repo://')&&v.integrity_sha256){const target=v.uri.slice(7),f=path.join(root,target),exists=fs.existsSync(f);refs.push({source:p,target,exists,pass:exists&&h(fs.readFileSync(f))===v.integrity_sha256});if(exists&&target.endsWith('.json'))walk(target);}for(const x of Object.values(v))if(x&&typeof x==='object')scan(x);}scan(o);}
walk('.agents/work-items/ACI-0283.json');walk('.agents/work-items/validation-reports/ACI-0283-VR-028305.json');walk('.agents/work-items/validation-reports/ACI-0283-VR-028306.json');walk('.agents/work-items/validation-reports/ACI-0283-VR-028307.json');const o={visited:[...seen],total:refs.length,passed:refs.filter(x=>x.pass).length,missingUnique:[...new Set(refs.filter(x=>!x.exists).map(x=>x.target))],references:refs};console.log(JSON.stringify(o,null,2));

process.exitCode=refs.every(x=>x.pass)?0:1;
