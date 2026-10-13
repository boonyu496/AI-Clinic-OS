import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  entryPath,
  validateReleaseEntry,
  assertOwnAcceptanceDeclaration,
} from "./formal-release-entry.mjs";

const root = process.cwd();
const original = JSON.parse(fs.readFileSync(entryPath));
function rejects(mutate, error) {
  const value = structuredClone(original);
  mutate(value);
  value.integrity_sha256 = canonicalHash(value);
  assert.throws(() => validateReleaseEntry(root, value), error);
}
test("actual accepted registry reaches entry with every missing prerequisite explicit", () => {
  const proof = validateReleaseEntry(root, original);
  assert.equal(proof.registry_acceptance, "AP-038301");
  assert.equal(proof.release_authorized, false);
  assert.ok(
    proof.blockers.includes("HISTORICAL_IMPLEMENTATION_PRINCIPAL_DISPUTED"),
  );
  assert.ok(
    proof.blockers.includes(
      "ENTRY_OWN_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE_REQUIRED",
    ),
  );
  assert.ok(
    proof.blockers.includes(
      "FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR",
    ),
  );
});
test("entry cannot change registry identity while retaining its AP", () =>
  rejects((v) => {
    v.formal_registry_ref = v.original_selector_snapshot_ref;
  }, /FORMAL_ENTRY_REGISTRY_BINDING/));
test("registry acceptance cannot be replaced by the preparation AP", () =>
  rejects((v) => {
    const ap = JSON.parse(
      fs.readFileSync(
        ".agents/work-items/approvals/ACI-0383-owner-final-acceptance.json",
      ),
    );
    const registry = JSON.parse(
      fs.readFileSync(ap.accepted_registry_ref.uri.slice(7)),
    );
    v.registry_acceptance_ref = registry.source_acceptance_ref;
  }, /FORMAL_ENTRY_REGISTRY_ACCEPTANCE/));
test("unaccepted selector snapshot cannot substitute for the original", () =>
  rejects((v) => {
    v.original_selector_snapshot_ref = v.formal_registry_ref;
  }, /FORMAL_ENTRY_ORIGINAL_SELECTOR/));
test("legacy principal cannot be silently resolved", () =>
  rejects((v) => {
    v.historical_principal = "RESOLVED";
  }, /FORMAL_ENTRY_FALSE_HISTORICAL_CLOSURE/));
test("registry AP cannot masquerade as corrective owner signature", () =>
  rejects((v) => {
    v.historical_owner_correction_ref = v.registry_acceptance_ref;
  }, /FORMAL_ENTRY_FALSE_HISTORICAL_CLOSURE/));
test("entry cannot self enable activation", () =>
  rejects((v) => {
    v.activation_authorized = true;
  }, /FORMAL_ENTRY_CANNOT_SELF_ACTIVATE/));
test("unknown override cannot waive the blockers", () =>
  rejects((v) => {
    v.skipHistoricalConflict = true;
  }, /FORMAL_ENTRY_SHAPE/));
test("another control's AP cannot satisfy own acceptance", () =>
  rejects((v) => {
    v.expected_entry_acceptance_path =
      ".agents/work-items/approvals/ACI-0383-owner-final-acceptance.json";
  }, /FORMAL_ENTRY_SELF_APPROVAL_PATH/));
test("actual preflight CLI exits blocked instead of claiming ready", () => {
  const result = spawnSync(
    process.execPath,
    [".agents/scripts/formal-release-entry.mjs", "--preflight"],
    { cwd: root, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /FORMAL_RELEASE_BLOCKED.*HISTORICAL_IMPLEMENTATION_PRINCIPAL_DISPUTED/,
  );
});
test("actual CI calls the new preflight and preserves all original release tests and gates", () => {
  const text = fs.readFileSync(
    ".github/workflows/immutable-release.yml",
    "utf8",
  );
  assert.match(
    text,
    /node \.agents\/scripts\/formal-release-entry\.mjs --preflight/,
  );
  for (const command of [
    "node --test .agents/scripts/release-gate.test.mjs .agents/scripts/accepted-scope-successor.test.mjs .agents/scripts/scope-freeze-binding.test.mjs",
    "--test .agents/scripts/source-acceptance-custody.test.mjs",
    "node .agents/scripts/accepted-scope-successor-check.mjs",
    "node .agents/scripts/check-release-gate.mjs",
  ])
    assert.ok(text.includes(command));
  assert.ok(
    text.indexOf("formal-release-entry.mjs --preflight") <
      text.indexOf("accepted-scope-successor-check.mjs"),
  );
});

// Synthetic declarations exercise only the missing future self-acceptance branch;
// they never become repository acceptance records or release authorization.
function declaration() {
  const own = {
    work_item_id: "ACI-0384",
    acceptance_type: "OWNER_FINAL_ACCEPTANCE",
    acceptance_granted: true,
    acceptance_principal: "project_owner@ai-clinic-os",
    implementation_principal: "codex@host",
    validation_principal: "cursor@host",
    accepted_candidate: {
      commit_sha: "1".repeat(40),
      validation_report: "VR-038401",
    },
  };
  const report = {
    work_item_id: "ACI-0384",
    report_id: "VR-038401",
    commit_or_tree_ref: "1".repeat(40),
    implementation_principal: "codex@host",
    validation_principal: "cursor@host",
    conclusion: "PASS",
    results: [{ status: "PASS" }],
  };
  return { own, report };
}
test("own declaration cannot use implementation principal as reviewer", () => {
  const { own, report } = declaration();
  own.validation_principal = "codex@host";
  report.validation_principal = "codex@host";
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
test("own declaration cannot borrow a report from another candidate", () => {
  const { own, report } = declaration();
  report.commit_or_tree_ref = "2".repeat(40);
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
test("own declaration cannot turn a failed review into acceptance", () => {
  const { own, report } = declaration();
  report.results[0].status = "FAIL";
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
test("missing own reviewer cannot satisfy the independent declaration", () => {
  const { own, report } = declaration();
  delete own.validation_principal;
  delete report.validation_principal;
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
