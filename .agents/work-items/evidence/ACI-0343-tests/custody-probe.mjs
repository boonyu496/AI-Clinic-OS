import fs from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// Actual AP/VR/raw originals restored from the offline package. The unsigned
// digest below tests the reader contract only; it is never a deploy approval.
const restoreRoot=process.env.ACI0343_RESTORE_ROOT || '/var/tmp/clinic-aci0343-offline';
assert(restoreRoot.startsWith('/var/tmp/clinic-aci0343-'));
const sourceRoot=restoreRoot+'/source';
const custodyRoot=restoreRoot+'/custody';
const gate=await import(pathToFileURL(sourceRoot+'/.agents/scripts/release-gate.mjs'));
const custody=await import(pathToFileURL(sourceRoot+'/.agents/scripts/source-acceptance-custody.mjs'));
const head=gate.git(sourceRoot,'rev-parse','HEAD').toString().trim();
const source=gate.cleanSource(sourceRoot,head);
const indexBytes=fs.readFileSync(custodyRoot+'/custody-index.json');
const index=JSON.parse(indexBytes),apRef=index.acceptance_ref;
assert.equal(gate.git(sourceRoot,'ls-tree','--name-only',index.source.commit_sha,'--',apRef.uri.slice(7)).toString().trim(),'');
assert.equal(gate.checkAcceptance(custodyRoot,apRef,index.source.commit_sha).acceptance_id,'AP-034201');
const descriptor={schema_version:'1.0.0',root:custodyRoot,index_ref:{uri:'repo://custody-index.json',integrity_sha256:gate.sha256(indexBytes)}};
const documents={source_acceptance_ref:apRef,source_acceptance_custody:descriptor};
const unsignedBindingContext={source_acceptance_custody_sha256:descriptor.index_ref.integrity_sha256};
assert.equal(custody.sourceAcceptance(sourceRoot,{source:index.source},documents,unsignedBindingContext).acceptance_id,'AP-034201');
assert.throws(()=>custody.sourceAcceptance(sourceRoot,{source:index.source},documents,{}),/SOURCE_CUSTODY_APPROVAL_BINDING/);
assert.throws(()=>custody.sourceAcceptance(sourceRoot,{source},documents,unsignedBindingContext),/SOURCE_CUSTODY_SOURCE_BINDING/);
assert.throws(()=>gate.checkAcceptance(sourceRoot,apRef,head),/ACCEPTANCE_BINDING/);
assert.throws(()=>gate.verifySigned(undefined,{keys:[]},'DEPLOY_APPROVAL',gate.sha256('NO_RELEASE_MANIFEST_NOT_BUILT')),/SIGNED_DOCUMENT_MISSING/);
fs.chmodSync(custodyRoot,0o755);
assert.throws(()=>custody.sourceAcceptance(sourceRoot,{source:index.source},documents,unsignedBindingContext),/SOURCE_CUSTODY_MUTABLE_OR_UNOWNED/);
fs.chmodSync(custodyRoot,0o555);
const scope=gate.acceptedScope(sourceRoot,head);
assert.equal(scope.required_items.length,32);
assert.deepEqual(gate.cleanSource(sourceRoot,head),source);
console.log(JSON.stringify({result:'PASS_REAL_SOURCE_AND_CUSTODY_CONTRACTS',source,scope_items:32,registry_acceptance:'AP-034201',custody_originals:Object.keys(index.files).length,post_signoff_AP_absent_in_original_accepted_tree:true,actual_posix_immutable_root_checks:'PASS',new_source_has_owner_AP:false,old_AP_for_new_source:'REJECTED',old_custody_index_for_new_source:'REJECTED',missing_custody_binding:'REJECTED',mutable_custody:'REJECTED',missing_deployment_signature:'SIGNED_DOCUMENT_MISSING',unsigned_context_is_approval:false,production_backup_restore:false,no_deploy:true}));
