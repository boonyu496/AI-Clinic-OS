import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { git, sha256, readRef, acceptedScope, checkAcceptance } from "../../../scripts/release-gate.mjs";

// Local source/approved-input audit, never build/deploy or platform access.
const root = process.cwd();
const source = "c4a6ca637b289a5c5de1346a31783ff20f56bdb3";
const frozen = (p) => JSON.parse(git(root, "show", source + ":" + p));
const queue = frozen("docs/governance/ACI-0313-EXECUTION-QUEUE.json");
const ledger = frozen("docs/governance/REQUEST-FULFILLMENT-LEDGER.json");
const tasks = new Map(ledger.requirements.map((r) => [r.task_ids[0], r]));
assert.equal(tasks.size, 30);
assert.deepEqual([...tasks.keys()].sort(), queue.tasks.map((t) => t.id).sort());
const scope = acceptedScope(root, source);
assert.equal(scope.required_items.length, 20);
const apPath = ".agents/work-items/approvals/ACI-0330-owner-final-acceptance.json";
const apRef = { uri: "repo://" + apPath, integrity_sha256: sha256(fs.readFileSync(apPath)) };
const ap = checkAcceptance(root, apRef, source);
assert.equal(ap.acceptance_id, "AP-033001");
assert.equal(ap.deployment_authorized, false);
const batches = queue.release_batches.map((batch) => {
  const rows = batch.requires.map((id) => {
    assert.ok(tasks.has(id), "Unknown planned task " + id);
    const r = tasks.get(id);
    return { task_id: id, title: r.title, implementation_status: r.implementation_status,
      software_acceptance_registered: r.implementation_status === "OWNER_ACCEPTED",
      production_status: r.production_status,
      unmet_dependencies: r.depends_on.filter((dep) => tasks.get(dep.slice(4))?.implementation_status !== "OWNER_ACCEPTED"),
      remaining_scope: r.blocked_reason, next_action: r.next_action };
  });
  return { batch_id: batch.id, purpose: batch.purpose,
    production_business_deployment_policy: batch.production_business_deployment,
    software_acceptance_registered: rows.filter((r) => r.software_acceptance_registered).map((r) => r.task_id),
    blocking_tasks: rows.filter((r) => !r.software_acceptance_registered || r.unmet_dependencies.length).map((r) => r.task_id),
    production_ready: false, rows };
});
assert.equal(batches[0].production_business_deployment_policy, false);
assert.equal(batches[0].blocking_tasks.length, 0);
assert.deepEqual(batches[1].blocking_tasks, ["W04", "W06", "W08", "W09", "W10", "W11", "W23A"]);
// AP is signed after the accepted Git candidate. The current clean-source +
// repo-relative deployment acceptance reader cannot find it in that tree.
const apInSource = git(root, "ls-tree", "--name-only", source, "--", apPath).toString().trim();
assert.equal(apInSource, "");
const projection = fs.mkdtempSync(path.join(os.tmpdir(), "aci0331-source-ap-projection-"));
let readFailure;
try { readRef(projection, apRef, true); } catch (error) { readFailure = error.code; }
assert.equal(readFailure, "ENOENT");
const requiredSigned = ["DEPLOY_APPROVAL", "DEPLOY_OPERATOR", "BACKUP_RESTORE", "SUPPLY_CHAIN", "VERSION_READBACK", "PRODUCTION_VERIFICATION"];
const report = {
  work_item_id: "ACI-0331", source_sha: source, source_tree: git(root, "rev-parse", source + "^{tree}").toString().trim(),
  result: "READ_ONLY_AUDIT_COMPLETE_RELEASE_BLOCKED", source_acceptance: "AP-033001",
  source_acceptance_ref: apRef, accepted_scope_items: scope.required_items,
  protected_behavior_paths: 873, requirements: 30, batches,
  source_acceptance_custody: { root_live_record: "VALID", in_exact_accepted_tree: false,
    pure_file_reader_on_source_projection: readFailure, finding_id: "F01_SOURCE_ACCEPTANCE_CUSTODY",
    boundary: "Exact source projection/file contract only; not a Linux deployment or Docker test",
    trigger: "deploy/verify require cleanSource(root, manifest.source.commit_sha), then deploymentPreflight checkAcceptance(root, repo-relative AP ref, same SHA)",
    locator: "infra/operations/release/release-production.mjs:411,554; .agents/scripts/release-gate.mjs:489,61",
    minimum_successor: "Governed source-acceptance evidence custody external to the clean source tree, bound to the exact source and trusted deployment approval; preserve raw/self/independent review checks, immutable files and path/permission limits. New reviewed control candidate required; do not ignore evidence or weaken cleanSource.",
    required_tests: ["accepted exact clean source plus complete external AP/VR/raw chain", "wrong SHA/tree/principal/raw/missing or escaping evidence rejected", "tampered external evidence or unbound deployment approval rejected", "dirty source still rejected", "timeout/read failure creates no deployment action"],
  },
  authorized_inputs: ["exact accepted source", "AP-033001 and VR-033001", "frozen execution queue and requirement ledger"],
  build_inputs: { batch_business_approval: "NOT_PROVIDED", release_id: "NOT_SELECTED",
    real_versions_config_knowledge_rules: "NOT_PROVIDED", exact_artifact_manifest_and_runtime_hashes: "NOT_BUILT",
    source_acceptance_custody: "BLOCKED_F01", remote_ci_and_branch_protection: "NOT_VERIFIED" },
  signed_production_inputs: Object.fromEntries(requiredSigned.map((name) => [name, "NOT_PROVIDED_FOR_THIS_CANDIDATE"])),
  next_actions: [
    "Independently review this read-only finding and its exact source/contract evidence; preserve original controls",
    "Claim minimal W02/W24 source-acceptance custody repair successor, reviewed before activating changed controls",
    "Obtain authorized official diagnosis/source/license/clinical adoption for W04/W12; do not enter W06/W13/W16 early",
    "Complete all seven B1 blocking task contracts and applicable real integrations before B1 release approval",
    "Only after applicable source/batch/configuration/backup/operator/CI gates authorize formal build/deployment separately",
  ],
  no_build: true, no_deploy: true, clinical_release_state: "GO_LIVE_WITHHELD",
};
console.log(JSON.stringify(report, null, 2));
