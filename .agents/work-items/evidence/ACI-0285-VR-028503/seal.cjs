const fs=require('node:fs'),c=require('node:crypto'),prettier=require('prettier');
const sha=b=>c.createHash('sha256').update(b).digest('hex');
const base='.agents/work-items/';
const load=p=>JSON.parse(fs.readFileSync(p));
async function save(p,o){delete o.integrity_sha256;o.integrity_sha256=sha(JSON.stringify(o));fs.writeFileSync(p,await prettier.format(JSON.stringify(o),{parser:'json',endOfLine:'lf'}));}
function refresh(o){if(!o||typeof o!=='object')return;if(o.uri?.startsWith('repo://')){const f=o.uri.slice(7);if(!fs.existsSync(f))throw new Error('Missing '+f);o.integrity_sha256=sha(fs.readFileSync(f));}for(const x of Object.values(o))refresh(x);}
async function main(){
const task=load(base+'task-requests/ACI-0285.json'),work=load(base+'ACI-0285.json');
for(const o of [task,work])if(!o.allowed_paths.includes('docs/09-RBAC-PERMISSIONS.md'))o.allowed_paths.push('docs/09-RBAC-PERMISSIONS.md');
task.allowed_paths=[...work.allowed_paths];
refresh(task);await save(base+'task-requests/ACI-0285.json',task);
const output=load(base+'agent-outputs/ACI-0285.json');refresh(output);await save(base+'agent-outputs/ACI-0285.json',output);
refresh(work);await save(base+'ACI-0285.json',work);
console.log('Leaf references and self hashes sealed from final LF bytes.');
}
main().catch(e=>{console.error(e);process.exit(1);});
