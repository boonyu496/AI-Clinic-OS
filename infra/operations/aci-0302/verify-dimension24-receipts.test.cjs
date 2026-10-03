"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const {
  reviewDimension2Receipt,
  reviewDimension4Receipt,
} = require("./verify-dimension24-receipts.cjs");

const evidenceDir = path.resolve(
  __dirname,
  "../../../.agents/work-items/evidence/ACI-0302",
);
function original(name) {
  return JSON.parse(fs.readFileSync(path.join(evidenceDir, name), "utf8"));
}

test("original dimension 2 receipt retains narrow API PASS and full UNVERIFIED", () => {
  const decision = reviewDimension2Receipt(
    original("dimension2-safety-negative-20261003014836.json"),
  );
  assert.equal(decision.safety_evaluate_subresult, "PASS");
  assert.equal(decision.dimension2_result, "UNVERIFIED");
  assert.equal(decision.all_negative_scenarios_strictly_blocked, false);
});

test("dimension 2 missing or duplicated API scenario fails its narrow subresult", () => {
  const receipt = original("dimension2-safety-negative-20261003014836.json");
  receipt.scenarios_results[0].scenario_id = "S2-02";
  assert.equal(
    reviewDimension2Receipt(receipt).safety_evaluate_subresult,
    "FAIL",
  );
});

test("original dimension 4 503, schema 400, unbalanced board and simulated recovery cannot pass", () => {
  const decision = reviewDimension4Receipt(
    original("dimension4-ops-reconcile-20261003015223.json"),
  );
  assert.deepEqual(decision.scenario_statuses, {
    "S4-01": "FAIL",
    "S4-02": "FAIL",
    "S4-03": "FAIL",
    "S4-04": "UNVERIFIED",
  });
  assert.equal(decision.dimension4_result, "FAIL");
  assert.equal(decision.recovery_rpo_rto_and_corrupted_backup_rejected, false);
});

test("HTTP 200 and self-reported booleans cannot hide an unbalanced board", () => {
  const receipt = original("dimension4-ops-reconcile-20261003015223.json");
  receipt.scenarios_results[2].test_passed = true;
  assert.equal(
    reviewDimension4Receipt(receipt).scenario_statuses["S4-03"],
    "FAIL",
  );
});

test("repaired dimension 2 receipt retains API PASS, formal sign blocked, and overall UNVERIFIED", () => {
  const receipt = original("dimension2-safety-negative-20261003033524.json");
  const decision = reviewDimension2Receipt(receipt);
  assert.equal(decision.safety_evaluate_subresult, "PASS");
  assert.equal(decision.dimension2_result, "UNVERIFIED");
  assert.equal(decision.all_negative_scenarios_strictly_blocked, false);
  assert.equal(receipt.formal_sign_blocked, true);
  assert.equal(receipt.formal_sign_blocked_scenario.sign_hard_blocked, true);
  assert.equal(receipt.formal_sign_blocked_scenario.draft_status_preserved, true);
});

test("repaired dimension 4 receipt honestly records FAIL with live ERP 503, schema 404, unbalanced board and unmeasured RPO/RTO", () => {
  const receipt = original("dimension4-ops-reconcile-20261003033949.json");
  const decision = reviewDimension4Receipt(receipt);
  assert.deepEqual(decision.scenario_statuses, {
    "S4-01": "FAIL",
    "S4-02": "FAIL",
    "S4-03": "FAIL",
    "S4-04": "UNVERIFIED",
  });
  assert.equal(decision.dimension4_result, "FAIL");
  assert.equal(decision.fefo_expiry_enforced, false);
  assert.equal(decision.negative_stock_forbidden_strictly, false);
  assert.equal(decision.reconciliation_and_decimal_precision_verified, false);
  assert.equal(decision.recovery_rpo_rto_and_corrupted_backup_rejected, false);
});
