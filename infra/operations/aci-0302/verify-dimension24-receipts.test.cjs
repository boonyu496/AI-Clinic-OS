/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const {
  reviewDimension2Receipt,
  reviewDimension4Receipt,
  reviewFormalSignBlockedScenario,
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

test("historical dimension 2 receipt retains narrow API PASS, but lacks line-bound sign proof", () => {
  const receipt = original("dimension2-safety-negative-20261003045947.json");
  const decision = reviewDimension2Receipt(receipt);
  assert.equal(decision.safety_evaluate_subresult, "PASS");
  assert.equal(decision.dimension2_result, "UNVERIFIED");
  assert.equal(decision.all_negative_scenarios_strictly_blocked, false);
  assert.equal(receipt.formal_sign_blocked, true);
  assert.equal(receipt.formal_sign_blocked_scenario.sign_hard_blocked, true);
  assert.equal(
    receipt.formal_sign_blocked_scenario.draft_status_preserved,
    true,
  );
  assert.equal(
    receipt.formal_sign_blocked_scenario.ui_sign_button_visible,
    true,
  );
  assert.equal(
    receipt.formal_sign_blocked_scenario.ui_sign_button_disabled,
    true,
  );
  const scenarioCheck = reviewFormalSignBlockedScenario(
    receipt.formal_sign_blocked_scenario,
  );
  assert.equal(scenarioCheck.pass, false);
  assert.equal(scenarioCheck.reason, "DRAFT_READBACK_FAILED");
});

test("formal sign blocked requires UI sign button to be explicitly visible and disabled", () => {
  const receipt = original("dimension2-safety-negative-20261003045947.json");
  const baseScenario = {
    ...receipt.formal_sign_blocked_scenario,
    saved_overdose_line_id:
      receipt.formal_sign_blocked_scenario.dose_out_of_range_finding.lineIds[0],
    draft_readback_status: 200,
  };

  // Case 1: Missing button (visible: false)
  const missingBtn = { ...baseScenario, ui_sign_button_visible: false };
  assert.deepEqual(reviewFormalSignBlockedScenario(missingBtn), {
    pass: false,
    reason: "UI_SIGN_BUTTON_NOT_VISIBLE",
  });

  // Case 2: Visible but enabled button (visible: true, disabled: false)
  const enabledBtn = {
    ...baseScenario,
    ui_sign_button_visible: true,
    ui_sign_button_disabled: false,
  };
  assert.deepEqual(reviewFormalSignBlockedScenario(enabledBtn), {
    pass: false,
    reason: "UI_SIGN_BUTTON_NOT_DISABLED",
  });

  // Case 3: Visible and disabled button
  const disabledBtn = {
    ...baseScenario,
    ui_sign_button_visible: true,
    ui_sign_button_disabled: true,
  };
  assert.equal(reviewFormalSignBlockedScenario(disabledBtn).pass, true);
});

test("formal sign blocked fails if any causal chain precondition is missing or unverified", () => {
  const receipt = original("dimension2-safety-negative-20261003045947.json");
  const base = {
    ...receipt.formal_sign_blocked_scenario,
    saved_overdose_line_id:
      receipt.formal_sign_blocked_scenario.dose_out_of_range_finding.lineIds[0],
    draft_readback_status: 200,
  };

  // Precondition 1: Safety facts not confirmed
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      patient_facts_confirmed: false,
    }),
    { pass: false, reason: "PATIENT_FACTS_NOT_CONFIRMED" },
  );

  // Precondition 2: Draft save failed
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      draft_saved_with_overdose: false,
    }),
    { pass: false, reason: "DRAFT_SAVE_FAILED" },
  );

  // Precondition 3: Overdose line not in readback
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      overdose_in_saved_draft: false,
    }),
    { pass: false, reason: "OVERDOSE_NOT_IN_SAVED_DRAFT" },
  );

  // Precondition 4: Evaluation status not OK
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      saved_overdose_line_id: "different-line",
    }),
    { pass: false, reason: "DOSE_FINDING_LINE_NOT_BOUND" },
  );

  // Precondition 5: Evaluation status not OK
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      evaluation_status_ok: false,
    }),
    { pass: false, reason: "EVALUATION_STATUS_NOT_OK" },
  );

  // Precondition 6: DOSE_OUT_OF_RANGE finding missing
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      dose_out_of_range_finding_found: false,
    }),
    { pass: false, reason: "DOSE_OUT_OF_RANGE_FINDING_MISSING" },
  );

  // Precondition 7: Sign API not returning 409
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      http_status: 200,
      error_code: undefined,
    }),
    { pass: false, reason: "SIGN_API_NOT_BLOCKED_WITH_409" },
  );

  // Precondition 8: Draft status not preserved
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      draft_status_preserved: false,
    }),
    { pass: false, reason: "DRAFT_STATUS_NOT_PRESERVED" },
  );

  // Precondition 8: Medication requests not empty
  assert.deepEqual(
    reviewFormalSignBlockedScenario({
      ...base,
      medication_requests_empty: false,
    }),
    { pass: false, reason: "MEDICATION_REQUESTS_NOT_EMPTY" },
  );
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

test("complete dimension 4 receipt with live multi-batch FEFO, negative stock 409, non-zero balanced board and measured RPO/RTO passes", () => {
  const completeReceipt = {
    scenarios_results: [
      {
        scenario_id: "S4-01",
        http_status: 200,
        response_snippet: {
          data: {
            readModel: {
              erpItemCode: "SYN-PARACETAMOL",
              allocationStatus: "PREVIEW_COMPLETE",
              readOnly: true,
              asOfDate: "2026-10-03",
              allocations: [
                {
                  batchId: "SYN-BATCH-20270101",
                  expiryDate: "2027-01-01",
                  allocatedBaseQuantity: "5",
                },
              ],
              excludedBatches: [
                {
                  batchId: "SYN-BATCH-EXPIRED",
                  expiryDate: "2025-01-01",
                  reason: "EXPIRED",
                },
              ],
            },
          },
        },
        multi_batch_response_snippet: {
          data: {
            readModel: {
              erpItemCode: "SYN-PARACETAMOL",
              allocationStatus: "PREVIEW_COMPLETE",
              readOnly: true,
              allocations: [
                {
                  batchId: "SYN-BATCH-20270101",
                  expiryDate: "2027-01-01",
                  allocatedBaseQuantity: "10",
                },
                {
                  batchId: "SYN-BATCH-20260920",
                  expiryDate: "2028-12-31",
                  allocatedBaseQuantity: "5",
                },
              ],
              excludedBatches: [
                {
                  batchId: "SYN-BATCH-EXPIRED",
                  reason: "EXPIRED",
                },
              ],
            },
          },
        },
        shortage_response_snippet: {
          data: {
            readModel: {
              erpItemCode: "SYN-PARACETAMOL",
              allocationStatus: "INSUFFICIENT_ELIGIBLE_STOCK",
              remainingBaseQuantity: "1",
            },
          },
        },
        multi_batch_fefo_verified: true,
        expired_batch_excluded: true,
      },
      {
        scenario_id: "S4-02",
        http_status: 409,
        signed_prescription_present: true,
        response_snippet: {
          error: { code: "NEGATIVE_STOCK_FORBIDDEN" },
        },
        pre_probe_watermarks: { binQty: 55, steCount: 23 },
        post_probe_watermarks: { binQty: 55, steCount: 23 },
        stock_delta: 0,
        stock_entries_delta: 0,
        prescription_remaining_gate: {
          http_status: 409,
          error_code: "QUANTITY_EXCEEDS_REMAINING",
          verified: true,
        },
        negative_stock_erp_gate: {
          rejected: true,
          rejection_code: "NEGATIVE_STOCK_FORBIDDEN",
          erp_status: 417,
          erp_error_title: "Insufficient Stock",
          draft_cleaned: true,
        },
        negative_stock_code_observed: true,
        negative_stock_prevented: true,
      },
      {
        scenario_id: "S4-03",
        http_status: 200,
        daily_summary_arithmetic_matched: true,
        payment_id: "pay-abc-123",
        charge_id: "charge-xyz-789",
        payment_http_status: 200,
        charge_readback_status: 200,
        charge_settled: true,
        payment_response: { status: "PAID" },
        response_snippet: {
          data: {
            board: {
              reconciliationHealth: {
                status: "BALANCED",
                isBalanced: true,
                unresolvedExceptionCount: 0,
                varianceMinor: 0,
                postedChargeCount: 5,
              },
            },
          },
        },
        detailed_reconciliation_health: {
          status: "BALANCED",
          isBalanced: true,
          unresolvedExceptionCount: 0,
          varianceMinor: 0,
          postedChargeCount: 5,
        },
        daily_summary_aggregate: {
          postedChargeCount: 5,
          billedTotalMinor: 500,
          receivedTotalMinor: 500,
          receivableTotalMinor: 0,
          cashTotalMinor: 500,
          bankTotalMinor: 0,
          thirdPartyTotalMinor: 0,
          netCashDrawerMinor: 500,
          openingCashDrawerMinor: 0,
          cashReceivedMinor: 500,
          cashRefundedMinor: 0,
          cashExpenseMinor: 0,
        },
      },
      {
        scenario_id: "S4-04",
        recovery_drill_passed: true,
        source_row_hash: "hash-abc-123",
        restored_row_hash: "hash-abc-123",
        exactMatch: true,
        drill_timestamp: "2026-10-03T07:44:59.000Z",
        rpo_rto_assessment: {
          rpo: { passed: true, measuredSeconds: 0.351, targetSeconds: 900 },
          rto: { passed: true, measuredSeconds: 4.003, targetSeconds: 14400 },
        },
        negativeProbes: [
          { id: "CIPHERTEXT_CORRUPTION", rejected: true, targetRowsOrTable: 0 },
          { id: "AUTH_TAG_CORRUPTION", rejected: true, targetRowsOrTable: 0 },
          { id: "TRUNCATED_ENVELOPE", rejected: true, targetRowsOrTable: 0 },
          {
            id: "PLAINTEXT_DIGEST_MISMATCH",
            rejected: true,
            targetRowsOrTable: 0,
          },
          { id: "WRONG_REGION", rejected: true, targetRowsOrTable: 0 },
          { id: "UNENCRYPTED_POLICY", rejected: true, targetRowsOrTable: 0 },
        ],
        zeroDirtyWritesBeforeRestore: true,
        corrupted_backup_rejections: [
          { testCase: "CIPHERTEXT_CORRUPTED", rejected: true },
          { testCase: "AUTH_TAG_TAMPERED", rejected: true },
        ],
      },
    ],
  };

  const decision = reviewDimension4Receipt(completeReceipt);
  assert.deepEqual(decision.scenario_statuses, {
    "S4-01": "PASS",
    "S4-02": "PASS",
    "S4-03": "PASS",
    "S4-04": "PASS",
  });
  assert.equal(decision.dimension4_result, "PASS");
  assert.equal(decision.fefo_expiry_enforced, true);
  assert.equal(decision.negative_stock_forbidden_strictly, true);
  assert.equal(decision.reconciliation_and_decimal_precision_verified, true);
  assert.equal(decision.recovery_rpo_rto_and_corrupted_backup_rejected, true);
});

test("counterfactual probe: verifier rejects S4-01 with deleted allocations", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-01",
        http_status: 200,
        response_snippet: {
          data: {
            readModel: {
              allocationStatus: "PREVIEW_COMPLETE",
              readOnly: true,
              // allocations deleted
            },
          },
        },
        multi_batch_fefo_verified: true,
        expired_batch_excluded: true,
      },
    ],
  };
  const decision = reviewDimension4Receipt(receipt);
  assert.equal(decision.scenario_statuses["S4-01"], "FAIL");
  assert.equal(decision.dimension4_result, "FAIL");
});

test("counterfactual probe: verifier rejects S4-02 with stock mutation or non-zero delta", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-02",
        http_status: 409,
        signed_prescription_present: true,
        response_snippet: {
          error: { code: "NEGATIVE_STOCK_FORBIDDEN" },
        },
        pre_probe_watermarks: { binQty: 55, steCount: 23 },
        post_probe_watermarks: { binQty: 54, steCount: 23 },
        stock_delta: 1,
        negative_stock_code_observed: true,
        negative_stock_prevented: true,
      },
    ],
  };
  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-02"], "PASS");
  assert.equal(decision.negative_stock_forbidden_strictly, false);
});

test("counterfactual probe: verifier rejects S4-02 with QUANTITY_EXCEEDS_REMAINING only", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-02",
        http_status: 409,
        signed_prescription_present: true,
        response_snippet: {
          error: { code: "QUANTITY_EXCEEDS_REMAINING" },
        },
        pre_probe_watermarks: { binQty: 55, steCount: 23 },
        post_probe_watermarks: { binQty: 55, steCount: 23 },
        stock_delta: 0,
        negative_stock_prevented: true,
      },
    ],
  };
  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-02"], "PASS");
  assert.equal(decision.negative_stock_forbidden_strictly, false);
});

test("counterfactual probe: verifier rejects S4-03 with arithmetic mismatch", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-03",
        http_status: 200,
        detailed_reconciliation_health: {
          status: "BALANCED",
          isBalanced: true,
          unresolvedExceptionCount: 0,
          varianceMinor: 0,
          postedChargeCount: 5,
        },
        daily_summary_aggregate: {
          postedChargeCount: 5,
          billedTotalMinor: 500,
          receivedTotalMinor: 9999, // tampered!
          receivableTotalMinor: 0,
          cashTotalMinor: 500,
          bankTotalMinor: 0,
          thirdPartyTotalMinor: 0,
          netCashDrawerMinor: 500,
          openingCashDrawerMinor: 0,
          cashReceivedMinor: 500,
          cashRefundedMinor: 0,
        },
      },
    ],
  };
  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-03"], "PASS");
  assert.equal(decision.reconciliation_and_decimal_precision_verified, false);
});

test("counterfactual probe: verifier rejects S4-04 with mismatched hash, year 2000, or excessive RPO", () => {
  const base = {
    scenario_id: "S4-04",
    recovery_drill_passed: true,
    source_row_hash: "hash-abc",
    restored_row_hash: "hash-abc",
    drill_timestamp: "2026-10-03T07:44:59.000Z",
    rpo_rto_assessment: {
      rpo: { passed: true, measuredSeconds: 0.351, targetSeconds: 900 },
      rto: { passed: true, measuredSeconds: 4.003, targetSeconds: 14400 },
    },
  };

  const hashMismatch = reviewDimension4Receipt({
    scenarios_results: [{ ...base, restored_row_hash: "mismatch" }],
  });
  assert.notEqual(hashMismatch.scenario_statuses["S4-04"], "PASS");

  const year2000 = reviewDimension4Receipt({
    scenarios_results: [{ ...base, drill_timestamp: "2000-01-01T00:00:00Z" }],
  });
  assert.notEqual(year2000.scenario_statuses["S4-04"], "PASS");

  const rpoExceeded = reviewDimension4Receipt({
    scenarios_results: [
      {
        ...base,
        rpo_rto_assessment: {
          ...base.rpo_rto_assessment,
          rpo: { passed: true, measuredSeconds: 99999, targetSeconds: 900 },
        },
      },
    ],
  });
  assert.notEqual(rpoExceeded.scenario_statuses["S4-04"], "PASS");
});

test("counterfactual probe: verifier rejects S4-01 when multi-batch allocations are out of FEFO order", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-01",
        http_status: 200,
        response_snippet: {
          data: {
            readModel: {
              allocationStatus: "PREVIEW_COMPLETE",
              readOnly: true,
              allocations: [
                {
                  batchId: "SYN-BATCH-2028",
                  expiryDate: "2028-12-31",
                  allocatedBaseQuantity: "5",
                },
                {
                  batchId: "SYN-BATCH-2027",
                  expiryDate: "2027-01-01",
                  allocatedBaseQuantity: "10",
                },
              ],
              excludedBatches: [
                { batchId: "SYN-BATCH-EXPIRED", reason: "EXPIRED" },
              ],
            },
          },
        },
        multi_batch_response_snippet: {
          data: {
            readModel: {
              allocationStatus: "PREVIEW_COMPLETE",
              readOnly: true,
              allocations: [
                {
                  batchId: "SYN-BATCH-2028",
                  expiryDate: "2028-12-31",
                  allocatedBaseQuantity: "5",
                },
                {
                  batchId: "SYN-BATCH-2027",
                  expiryDate: "2027-01-01",
                  allocatedBaseQuantity: "10",
                },
              ],
            },
          },
        },
        multi_batch_fefo_verified: true,
        expired_batch_excluded: true,
      },
    ],
  };

  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-01"], "PASS");
  assert.equal(decision.dimension4_result, "FAIL");
});

test("counterfactual probe: verifier rejects S4-02 when ERP rejection is a 401 or missing negative-stock code", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-02",
        http_status: 401,
        signed_prescription_present: true,
        response_snippet: {
          error: { code: "UNAUTHORIZED" },
        },
        pre_probe_watermarks: { binQty: 55, steCount: 23 },
        post_probe_watermarks: { binQty: 55, steCount: 23 },
        stock_delta: 0,
        negative_stock_prevented: false,
      },
    ],
  };

  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-02"], "PASS");
  assert.equal(decision.negative_stock_forbidden_strictly, false);
});

test("counterfactual probe: verifier rejects S4-03 when payment_id or payment evidence is missing", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-03",
        http_status: 200,
        detailed_reconciliation_health: {
          status: "BALANCED",
          isBalanced: true,
          unresolvedExceptionCount: 0,
          varianceMinor: 0,
          postedChargeCount: 5,
        },
        daily_summary_aggregate: {
          postedChargeCount: 5,
          billedTotalMinor: 500,
          receivedTotalMinor: 500,
          receivableTotalMinor: 0,
          cashTotalMinor: 500,
          bankTotalMinor: 0,
          thirdPartyTotalMinor: 0,
          netCashDrawerMinor: 500,
          openingCashDrawerMinor: 0,
          cashReceivedMinor: 500,
          cashRefundedMinor: 0,
        },
      },
    ],
  };

  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-03"], "PASS");
  assert.equal(decision.reconciliation_and_decimal_precision_verified, false);
});

test("counterfactual probe: verifier rejects S4-04 when recovery negative probes or zero-dirty-write proof is removed", () => {
  const receipt = {
    scenarios_results: [
      {
        scenario_id: "S4-04",
        recovery_drill_passed: true,
        source_row_hash: "hash-abc-123",
        restored_row_hash: "hash-abc-123",
        drill_timestamp: "2026-10-03T07:44:59.000Z",
        rpo_rto_assessment: {
          rpo: { passed: true, measuredSeconds: 0.351, targetSeconds: 900 },
          rto: { passed: true, measuredSeconds: 4.003, targetSeconds: 14400 },
        },
        live_drill_evidence: {
          verification: {
            negativeProbes: [],
            zeroDirtyWritesBeforeRestore: false,
          },
        },
      },
    ],
  };

  const decision = reviewDimension4Receipt(receipt);
  assert.notEqual(decision.scenario_statuses["S4-04"], "PASS");
  assert.equal(decision.recovery_rpo_rto_and_corrupted_backup_rejected, false);
});

test("complete dimension 2 receipt with all 15 scenarios and verified formal sign hard-block passes", () => {
  const receipt = original("dimension2-safety-negative-20261003061436.json");
  const decision = reviewDimension2Receipt(receipt);
  assert.equal(decision.safety_evaluate_subresult, "PASS");
  assert.equal(decision.formal_sign_hard_blocked_subresult, "PASS");
  assert.equal(decision.dimension2_result, "PASS");
  assert.equal(decision.all_negative_scenarios_strictly_blocked, true);
  assert.deepEqual(decision.missing_evidence, []);
});

test("counterfactual probe: verifier rejects dimension 2 when formal sign returns 200 or lacks 409", () => {
  const receipt = original("dimension2-safety-negative-20261003061436.json");
  const mutated = {
    ...receipt,
    formal_sign_blocked_scenario: {
      ...receipt.formal_sign_blocked_scenario,
      http_status: 200,
      error_code: null,
    },
  };
  const decision = reviewDimension2Receipt(mutated);
  assert.equal(decision.safety_evaluate_subresult, "PASS");
  assert.equal(decision.formal_sign_hard_blocked_subresult, "FAIL");
  assert.equal(decision.dimension2_result, "UNVERIFIED");
  assert.equal(decision.all_negative_scenarios_strictly_blocked, false);
});
