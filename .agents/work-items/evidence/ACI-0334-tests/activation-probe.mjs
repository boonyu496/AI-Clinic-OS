import fs from "node:fs";
import assert from "node:assert/strict";
import { canonicalHash } from "../../../scripts/request-fulfillment.mjs";
import { acceptedScope, git, gitHashes, sha256, inside, safeRelative, readRef, checkAcceptance, requireGate } from "../../../scripts/release-gate.mjs";
import { activeSuccessorScope, selectorPath } from "../../../scripts/accepted-scope-successor.mjs";

// Read-only real AP/Git activation probe. Does not invoke build/deploy.
const root = process.cwd(), source = git(root, "rev-parse", "HEAD").toString().trim();
const accepted = "d1fd6102b45f7ce0582124ec69c8ec20628cf9de";
const selector = JSON.parse(fs.readFileSync(selectorPath));
const original = JSON.parse(git(root, "show", accepted + ":" + selectorPath));
const { control_activation_acceptance_ref: omittedCurrent, ...currentFields } = selector;
const { control_activation_acceptance_ref: omittedOriginal, ...acceptedFields } = original;
assert.equal(omittedOriginal, null);
assert.deepEqual(currentFields, acceptedFields);
assert.ok(omittedCurrent);
const scope = acceptedScope(root, source);
const registry = JSON.parse(readRef(root, selector.registry_ref));
assert.equal(scope.required_items.length, 23);
assert.equal(Object.keys(registry.files).length, 873);
for (const id of [...registry.required_items, "ACI-0330", "ACI-0332", "ACI-0333"]) assert.ok(scope.required_items.includes(id));
const ap = readRef(root, selector.control_activation_acceptance_ref, true);
assert.equal(ap.acceptance_id, "AP-033301");
assert.equal(ap.accepted_candidate.commit_sha, accepted);
assert.equal(ap.deployment_authorized, false);
const h = { git, gitHashes, sha256, inside, safeRelative, readRef, checkAcceptance, requireGate };
assert.throws(() => activeSuccessorScope(root, source, { ...selector, control_activation_acceptance_ref: null }, h), /RELEASE_CONTROL_AWAITING_ACCEPTANCE/);
assert.throws(() => activeSuccessorScope(root, source, { ...selector, control_activation_acceptance_ref: selector.prior_control_acceptance_refs[1] }, h), /SCOPE_SHAPE|CONTROL_SCOPE_NOT_REGISTERED/);
const controls = git(root, "ls-tree", "-r", "--name-only", accepted).toString().trim().split("\n")
  .filter((p) => /^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p) || p === "package.json");
assert.deepEqual(gitHashes(root, accepted, controls), gitHashes(root, source, controls));
console.log(JSON.stringify({ work_item_id: "ACI-0334", result: "PASS", source_sha: source,
  accepted_controls_sha: accepted, acceptance: "AP-033301", required_items: 23, original_business_items: 20,
  protected_paths: 873, unchanged_controls: controls.length, controls_sha256: canonicalHash(gitHashes(root, source, controls)),
  selector_original_fields: "UNCHANGED", missing_control_acceptance: "REJECTED", old_F01_acceptance: "REJECTED",
  deployment_authorized: false, no_build: true, no_deploy: true, evidence_grade: "REAL_LOCAL_AP_GIT_SOURCE_ONLY" }));
