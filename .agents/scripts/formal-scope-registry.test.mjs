import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  validateFormalRegistry,
  registryPath,
} from "./formal-scope-registry.mjs";

// Real accepted source/evidence; no fake owner decisions or test acceptance.
const root = process.cwd();
const original = JSON.parse(fs.readFileSync(registryPath));
function rejects(mutate, code) {
  const value = structuredClone(original);
  mutate(value);
  value.integrity_sha256 = canonicalHash(value);
  assert.throws(() => validateFormalRegistry(root, value), code);
}

test("real formal candidate binds signed source and remains non-activatable", () => {
  const proof = validateFormalRegistry(root, original);
  assert.equal(proof.business_paths, 937);
  assert.equal(proof.required_items, 61);
  assert.equal(proof.supplemental_paths, 50);
  assert.equal(proof.activation_authorized, false);
  assert.equal(proof.historical_status, "DISPUTED");
});
test("missing mandatory accepted version is refused", () =>
  rejects((v) => {
    v.required_items = v.required_items.filter((x) => x !== "ACI-0381");
  }, /FORMAL_SCOPE_SCHEMA|FORMAL_SCOPE_MANDATORY_OMISSION/));
test("replacing a mandatory id while preserving count is refused", () =>
  rejects((v) => {
    v.required_items[v.required_items.indexOf("ACI-0381")] = "ACI-0999";
  }, /FORMAL_SCOPE_MANDATORY_OMISSION/));
test("business path omission is refused", () =>
  rejects((v) => {
    delete v.files["apps/doctor-web/package.json"];
  }, /FORMAL_SCOPE_SOURCE_BYTES/));
test("rehashing registry cannot authorize changed business bytes", () =>
  rejects((v) => {
    v.files["apps/doctor-web/package.json"] = "0".repeat(64);
  }, /FORMAL_SCOPE_SOURCE_BYTES/));
test("original record cannot be omitted", () =>
  rejects(
    (v) => v.original_records.pop(),
    /FORMAL_SCOPE_SCHEMA|FORMAL_SCOPE_RECORD_OMISSION/,
  ));
test("additional scope cannot claim merged parallel source", () =>
  rejects((v) => {
    v.additional_records.find((x) => x.work_item_id === "ACI-0381").inclusion =
      "MERGED";
  }, /FORMAL_SCOPE_RECORD_OMISSION/));
test("supplemental path cannot be replaced", () =>
  rejects((v) => {
    v.supplemental_witnesses[0].source_blob = "0".repeat(40);
  }, /FORMAL_SCOPE_SUPPLEMENTAL_WITNESS/));
test("source cannot be switched to another accepted candidate", () =>
  rejects((v) => {
    v.candidate_sha = "d5602ac147d8fcd6692afc98da4363ba9f11718c";
  }, /FORMAL_SCOPE_SOURCE_ACCEPTANCE/));
test("another AP cannot provide the source acceptance", () =>
  rejects((v) => {
    const p =
      ".agents/work-items/approvals/ACI-0378-owner-final-acceptance.json";
    const digest = original.additional_records.find(
      (x) => x.work_item_id === "ACI-0378",
    ).acceptance_ref.integrity_sha256;
    v.source_acceptance_ref = { uri: "repo://" + p, integrity_sha256: digest };
  }, /FORMAL_SCOPE_SOURCE_ACCEPTANCE/));
test("control byte drift is refused", () =>
  rejects((v) => {
    v.controls["package.json"] = "0".repeat(64);
  }, /FORMAL_SCOPE_CONTROL_BYTES/));
test("custody root cannot escape", () =>
  rejects((v) => {
    v.custody_root = "../private";
  }, /FORMAL_SCOPE_SCHEMA/));
test("disputed historical principal cannot be relabelled resolved", () =>
  rejects((v) => {
    v.historical_reconciliations[0].implementation_principal_status =
      "RESOLVED";
  }, /FORMAL_SCOPE_FALSE_RECONCILIATION/));
test("owner correction cannot be invented", () =>
  rejects((v) => {
    v.historical_reconciliations[0].owner_corrective_receipt_ref =
      v.source_acceptance_ref;
  }, /FORMAL_SCOPE_FALSE_RECONCILIATION/));
test("registry activation cannot be self enabled", () =>
  rejects((v) => {
    v.activation_authorized = true;
  }, /FORMAL_SCOPE_SCHEMA/));
test("unexpected override cannot be added", () =>
  rejects((v) => {
    v.ignoreHistoricalConflict = true;
  }, /FORMAL_SCOPE_SCHEMA/));
test("schema contract hash drift is refused", () =>
  rejects((v) => {
    v.contract_ref.integrity_sha256 = "0".repeat(64);
  }, /FORMAL_SCOPE_CONTRACT_BYTES/));
test("actual CLI rejects activation of this candidate", () => {
  const result = spawnSync(
    process.execPath,
    [".agents/scripts/formal-scope-registry.mjs", "--require-activation"],
    { cwd: root, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /FORMAL_SCOPE_AWAITING_SELF_ACCEPTANCE_AND_HISTORICAL_RECONCILIATION/,
  );
});
test("an unrelated predecessor cannot replace the accepted lineage", () =>
  rejects((v) => {
    v.predecessor_registry_ref = v.preparation_ref;
  }, /FORMAL_SCOPE_PREDECESSOR/));
