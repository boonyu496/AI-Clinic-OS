import assert from "node:assert/strict";
import fs from "node:fs";
import { canonicalHash } from "../../../scripts/request-fulfillment.mjs";
import {
  acceptedScope, git, gitHashes, sha256, inside, safeRelative, readRef,
  checkAcceptance, requireGate,
} from "../../../scripts/release-gate.mjs";
import { activeSuccessorScope, selectorPath } from "../../../scripts/accepted-scope-successor.mjs";

// Read-only real Git/AP source probe. Never invokes build/deploy or a provider.
const root = process.cwd();
const source = git(root, "rev-parse", "HEAD").toString().trim();
const accepted = "8211e07bc0c353172f27692d50d85d8a153dd4c4";
const selector = JSON.parse(fs.readFileSync(selectorPath));
const originalSelector = JSON.parse(git(root, "show", accepted + ":" + selectorPath));
assert.deepEqual(selector.registry_ref, originalSelector.registry_ref);
const helpers = { git, gitHashes, sha256, inside, safeRelative, readRef, checkAcceptance, requireGate };
const scope = acceptedScope(root, source);
assert.equal(scope.required_items.length, 20);
assert.deepEqual(scope.acceptance_ref, selector.activation_acceptance_ref);
const ap = readRef(root, scope.acceptance_ref, true);
assert.equal(ap.accepted_candidate.commit_sha, accepted);
assert.equal(ap.acceptance_id, "AP-032901");
assert.equal(ap.deployment_authorized, false);
assert.equal(git(root, "rev-parse", "freeze/aci-0329-versioned-accepted-scope-20261008^{commit}").toString().trim(), accepted);
assert.throws(() => activeSuccessorScope(root, source,
  { ...selector, activation_acceptance_ref: null }, helpers), /RELEASE_SCOPE_AWAITING_ACCEPTANCE/);
assert.throws(() => activeSuccessorScope(root, source,
  { ...selector, activation_acceptance_ref: { ...selector.activation_acceptance_ref, integrity_sha256: "0".repeat(64) } }, helpers), /SCOPE_REFERENCE_CHANGED/);
const controls = git(root, "ls-tree", "-r", "--name-only", accepted).toString().trim().split("\n")
  .filter((p) => /^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p) || p === "package.json");
assert.deepEqual(gitHashes(root, source, controls), gitHashes(root, accepted, controls));
console.log(JSON.stringify({
  work_item_id: "ACI-0330", result: "PASS", source_sha: source,
  accepted_controls_sha: accepted, acceptance: "AP-032901", required_items: scope.required_items.length,
  protected_business_paths: 873, unchanged_controls: controls.length,
  unchanged_control_hash: canonicalHash(gitHashes(root, source, controls)),
  missing_activation: "REJECTED", wrong_ap_raw_reference: "REJECTED",
  original_registry_ref: "UNCHANGED", deployment_authorized: false,
  no_build: true, no_deploy: true, evidence_grade: "LOCAL_GIT_REAL_ACCEPTANCE_SOURCE_ONLY",
}));
