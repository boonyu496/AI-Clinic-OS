import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

// Run in a task-owned local clone; all AP/VR/source bytes are actual repository
// evidence. Negative commits only alter that disposable clone, never the source.
const root=process.cwd();
assert(root.replaceAll('\\','/').endsWith('/clinic-aci0354-real-negative-fixture'));
const release=await import(pathToFileURL(path.join(root,'.agents/scripts/release-gate.mjs')));
const { canonicalHash }=await import(pathToFileURL(path.join(root,'.agents/scripts/request-fulfillment.mjs')));
const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe'],maxBuffer:64*1024*1024}).toString().trim();
const selp='.agents/work-items/evidence/accepted-scope-active.json';
const rp='.agents/work-items/evidence/ACI-0353-accepted-scope-v2.json';
const ip='.agents/work-items/evidence/ACI-0352-inclusion-result.json';
const read=(p)=>JSON.parse(fs.readFileSync(path.join(root,p)));
const originalSel=read(selp),originalReg=read(rp),inventory=read(ip);
const base=git('rev-parse','HEAD');
assert.equal(git('status','--porcelain'),'');
const proof=release.successorScopePreflight(root,base);
assert.equal(proof.registry.records.length,35);
assert.equal(proof.registry.required_items.length,43);
assert.equal(Object.keys(proof.registry.files).length,876);
assert(inventory.required_items.every(id=>proof.registry.required_items.includes(id)));
assert.deepEqual(release.gitHashes(root,base,Object.keys(inventory.controls)),inventory.controls);
const controlPaths=git('ls-tree','-r','--name-only',base).split('\n').filter(p=>/^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p)||p==='package.json').sort();
assert.deepEqual(controlPaths,Object.keys(inventory.controls).sort());
assert.equal(originalSel.activation_acceptance_ref.uri,"repo://.agents/work-items/approvals/ACI-0353-owner-final-acceptance.json");
assert.equal(release.acceptedScope(root,base).required_items.length,43);
git('config','user.name','codex local negative fixture');
git('config','user.email','local-fixture@example.invalid');
const restore=new Map();
function write(p,value){
 const file=path.join(root,p);
 if(!restore.has(p))restore.set(p,fs.readFileSync(file));
 fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
}
function reset(){for(const[p,b]of restore)fs.writeFileSync(path.join(root,p),b);}
function commit(){git('add','--all');git('commit','--quiet','--allow-empty','-m','Explicit real-evidence negative case in task-local clone');return git('rev-parse','HEAD');}
function registryCase(change){
 const r=structuredClone(originalReg);change(r);r.integrity_sha256=canonicalHash(r);write(rp,r);
 const sel=structuredClone(originalSel);sel.registry_ref.integrity_sha256=release.sha256(fs.readFileSync(path.join(root,rp)));write(selp,sel);
}
const negatives=[];
function reject(name,modify,expected,entry='preflight'){
 reset();modify();const candidate=commit();
 try{
  if(entry==='preflight')release.successorScopePreflight(root,candidate);
  else release.acceptedScope(root,candidate);
  assert.fail('Unexpected approval: '+name);
 }
 catch(error){assert.equal(error.message,expected,name);negatives.push({name,rejection:error.message});}
}
reject('omitted_accepted_record',()=>registryCase(r=>r.records.pop()),'SCOPE_ACCEPTED_ITEM_OMISSION');
reject('omitted_mandatory_function',()=>registryCase(r=>r.required_items.pop()),'SCOPE_REQUIRED_ITEM_OMISSION');
reject('omitted_business_path',()=>registryCase(r=>delete r.files[Object.keys(r.files)[0]]),'SCOPE_FILE_OMISSION');
reject('unreviewed_registry_hash',()=>registryCase(r=>r.files[Object.keys(r.files)[0]]='0'.repeat(64)),'SCOPE_REGISTRY_BYTES');
reject('altered_custody_original',()=>write(originalReg.evidence_root+'/'+originalReg.source_acceptance_ref.uri.slice(7),'altered original\n'),'SCOPE_CUSTODY_CHANGED');
reject('wrong_source_acceptance',()=>registryCase(r=>r.candidate_sha='575025844a8d5bfca05adf14230c7dcd3bf7b1e8'),'ACCEPTANCE_BINDING');
reject('unknown_business_file',()=>{
 const p='apps/doctor-web/aci0354-negative-only.ts';fs.writeFileSync(path.join(root,p),'// explicit task-local negative fixture\n');
},'SCOPE_UNKNOWN_BEHAVIOR_PATH');
// Remove only this script-created test file, within this named disposable clone.
const added=path.join(root,'apps/doctor-web/aci0354-negative-only.ts');
assert(path.resolve(added).startsWith(path.resolve(root)+path.sep));fs.unlinkSync(added);
reject('old_inventory_AP_cannot_activate_new_registry',()=>{
 const sel=structuredClone(originalSel);sel.activation_acceptance_ref={uri:'repo://.agents/work-items/approvals/ACI-0352-owner-final-acceptance.json',integrity_sha256:release.sha256(fs.readFileSync(path.join(root,'.agents/work-items/approvals/ACI-0352-owner-final-acceptance.json')))};write(selp,sel);
},'SCOPE_ACTIVATION_BINDING','active');
reject('old_registry_AP_cannot_activate_new_registry',()=>{
 const sel=structuredClone(originalSel);sel.activation_acceptance_ref={uri:'repo://.agents/work-items/approvals/ACI-0349-owner-final-acceptance.json',integrity_sha256:release.sha256(fs.readFileSync(path.join(root,'.agents/work-items/approvals/ACI-0349-owner-final-acceptance.json')))};write(selp,sel);
},'SCOPE_ACTIVATION_BINDING','active');
reject('missing_registry_acceptance',()=>{const sel=structuredClone(originalSel);sel.activation_acceptance_ref=null;write(selp,sel);},'RELEASE_SCOPE_AWAITING_ACCEPTANCE','active');
reject('changed_control_source',()=>{const p='.agents/scripts/check-source-lint.mjs';write(p,fs.readFileSync(path.join(root,p),'utf8')+'\n');},'SCOPE_UNACCEPTED_CONTROL_SUCCESSOR','active');
reject('changed_activation_AP_original',()=>{const p=originalSel.activation_acceptance_ref.uri.slice(7);write(p,fs.readFileSync(path.join(root,p),'utf8')+'\n');},'SCOPE_REFERENCE_CHANGED','active');
reset();commit();
assert.equal(release.successorScopePreflight(root,git('rev-parse','HEAD')).registry.records.length,35);
assert.equal(release.acceptedScope(root,git('rev-parse','HEAD')).required_items.length,43);
const dirty=structuredClone(originalSel);dirty.activation_acceptance_ref={uri:'repo://.agents/work-items/approvals/ACI-0352-owner-final-acceptance.json',integrity_sha256:'0'.repeat(64)};write(selp,dirty);
assert.throws(()=>release.successorScopePreflight(root,git('rev-parse','HEAD')),/^Error: SCOPE_UNCOMMITTED_EVIDENCE$/);
negatives.push({name:'uncommitted_selector',rejection:'SCOPE_UNCOMMITTED_EVIDENCE'});
reset();commit();
console.log(JSON.stringify({result:'PASS',real_source_checkpoint:base,accepted_records:35,required_items:43,business_paths:876,unchanged_controls:controlPaths.length,source_scope:'ACTIVE_LOCAL_SOURCE_PASS',source_gate:'PASS_LOCAL_SOURCE_ONLY',negatives,fixture:'TASK_LOCAL_COMMITS_USING_ACTUAL_AP_VR_GIT_BYTES_NOT_RELEASE_APPROVAL',no_build:true,no_deploy:true}));
