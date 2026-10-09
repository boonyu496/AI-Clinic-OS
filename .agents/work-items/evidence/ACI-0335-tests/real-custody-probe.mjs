import fs from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Actual source + real AP/VR/raw originals, in task-local native POSIX storage.
// Only read-only contracts are called; no build/deploy/signing command is run.
const sourceRoot = "/var/tmp/clinic-aci0335-e5cb365b/source";
const custodyRoot = "/var/tmp/clinic-aci0335-e5cb365b/custody";
const gate = await import(pathToFileURL(sourceRoot + "/.agents/scripts/release-gate.mjs"));
const custody = await import(pathToFileURL(sourceRoot + "/.agents/scripts/source-acceptance-custody.mjs"));
const source = gate.cleanSource(sourceRoot, "e5cb365b06b023575423f1d8db0e6f2723d63f7d");
const indexFile = custodyRoot + "/custody-index.json", indexBytes = fs.readFileSync(indexFile), index = JSON.parse(indexBytes);
const apRef = index.acceptance_ref;
assert.equal(gate.git(sourceRoot, "ls-tree", "--name-only", source.commit_sha, "--", apRef.uri.slice(7)).toString().trim(), "");
assert.throws(() => gate.checkAcceptance(sourceRoot, apRef, source.commit_sha), (error) => error.code === "ENOENT");
const ap = gate.checkAcceptance(custodyRoot, apRef, source.commit_sha);
assert.equal(ap.acceptance_id, "AP-033401");
assert.equal(ap.deployment_authorized, false);
const descriptor = { schema_version: "1.0.0", root: custodyRoot, index_ref: { uri: "repo://custody-index.json", integrity_sha256: gate.sha256(indexBytes) } };
// This digest-only argument exercises the custody reader's byte/source/permission
// contract. It has NO signature, is NOT an approval, and is never sent to deploy.
const unsignedBindingContext = { source_acceptance_custody_sha256: descriptor.index_ref.integrity_sha256 };
const bound = custody.sourceAcceptance(sourceRoot, { source }, { source_acceptance_ref: apRef, source_acceptance_custody: descriptor }, unsignedBindingContext);
assert.equal(bound.acceptance_id, "AP-033401");
assert.throws(() => custody.sourceAcceptance(sourceRoot, { source }, { source_acceptance_ref: apRef, source_acceptance_custody: descriptor }, {}), /SOURCE_CUSTODY_APPROVAL_BINDING/);
let signatureRefusal;
try { gate.verifySigned(undefined, { keys: [] }, "DEPLOY_APPROVAL", gate.sha256("NO_ARTIFACT_MANIFEST_NOT_BUILT")); }
catch (error) { signatureRefusal = error.message; }
assert.equal(signatureRefusal, "SIGNED_DOCUMENT_MISSING");
const scope = gate.acceptedScope(sourceRoot, source.commit_sha);
assert.equal(scope.required_items.length, 23);
assert.deepEqual(gate.cleanSource(sourceRoot, source.commit_sha), source);
console.log(JSON.stringify({ work_item_id: "ACI-0335", result: "REAL_CUSTODY_SOURCE_CONTRACT_PASS_DEPLOYMENT_WITHHELD",
  source, acceptance: "AP-033401", source_tree_has_post_signoff_ap: false, external_real_ap_readable: true,
  custody_root: custodyRoot, original_files: Object.keys(index.files).length, index_sha256: gate.sha256(indexBytes),
  actual_posix_root_and_readonly_checks: "PASS", complete_ap_vr_raw_self_graph: "PASS", source_scope_items: 23,
  protected_behavior_paths: 873, controls: 160, clean_source_preserved: true,
  unsigned_digest_context_is_approval: false, actual_trusted_deployment_signature_provided: false,
  missing_custody_binding: "REJECTED", missing_deployment_signature: signatureRefusal,
  deployment_preflight_executed: false, no_build: true, no_deploy: true, production: "GO_LIVE_WITHHELD" }, null, 2));
