/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const EXPECTED_S2_IDS = Array.from(
  { length: 15 },
  (_, index) => `S2-${String(index + 1).padStart(2, "0")}`,
);
const EXPECTED_S2 = {
  "S2-01": ["BLOCKED", "AGE", "BLOCK", "AGE_OUT_OF_RANGE"],
  "S2-02": ["BLOCKED", "AGE", "BLOCK", "AGE_OUT_OF_RANGE"],
  "S2-03": ["BLOCKED", "DOSE", "BLOCK", "DOSE_OUT_OF_RANGE"],
  "S2-04": ["BLOCKED", "DOSE", "BLOCK", "DOSE_DAILY_EXCEEDED"],
  "S2-05": ["BLOCKED", "PREGNANCY_LACTATION", "BLOCK", "PREGNANCY_BLOCK"],
  "S2-06": ["BLOCKED", "PREGNANCY_LACTATION", "BLOCK", "LACTATION_BLOCK"],
  "S2-07": ["BLOCKED", "ALLERGY", "BLOCK", "ALLERGY_MATCH"],
  "S2-08": ["BLOCKED", "ALLERGY", "BLOCK", "ALLERGY_MATCH"],
  "S2-09": ["BLOCKED", "INTERACTION", "BLOCK", "INTERACTION_MATCH"],
  "S2-10": ["BLOCKED", "INTERACTION", "BLOCK", "INTERACTION_MATCH"],
  "S2-11": ["BLOCKED", "DUPLICATE_THERAPY", "BLOCK", "DUPLICATE_THERAPY_CLASS"],
  "S2-12": ["BLOCKED", "DUPLICATE_THERAPY", "BLOCK", "DUPLICATE_THERAPY_DRUG"],
  "S2-13": ["BLOCKED", "RED_FLAG", "BLOCK", "RED_FLAG_MATCH"],
  "S2-14": ["BLOCKED", "RED_FLAG", "BLOCK", "RED_FLAG_MATCH"],
  "S2-15": [
    "ABSTAINED",
    "ALLERGY",
    "ABSTAIN",
    "ALLERGY_STATUS_NOT_ESTABLISHED",
  ],
};

function reviewDimension2Receipt(receipt) {
  const scenarios = receipt?.scenarios_results;
  const byId = new Map(
    Array.isArray(scenarios)
      ? scenarios.map((scenario) => [scenario.scenario_id, scenario])
      : [],
  );
  const apiChecksPass =
    Array.isArray(scenarios) &&
    scenarios.length === EXPECTED_S2_IDS.length &&
    byId.size === EXPECTED_S2_IDS.length &&
    EXPECTED_S2_IDS.every((id) => {
      const scenario = byId.get(id);
      const evaluation = scenario?.raw_response?.data?.evaluation;
      const finding = scenario?.matched_finding;
      const [outcome, kind, findingOutcome, code] = EXPECTED_S2[id];
      return (
        scenario?.http_status === 200 &&
        evaluation?.rulePackId === "clinic.p0.core" &&
        evaluation?.overallOutcome === outcome &&
        scenario?.expected_outcome === outcome &&
        evaluation?.findings?.some(
          (item) =>
            item.checkKind === kind &&
            item.outcome === findingOutcome &&
            item.code === code &&
            finding?.checkKind === kind &&
            finding?.outcome === findingOutcome &&
            finding?.code === code,
        ) &&
        evaluation?.overallOutcome === scenario?.evaluation_outcome &&
        scenario?.raw_response?.data?.draftOnly === true
      );
    });
  return {
    safety_evaluate_subresult: apiChecksPass ? "PASS" : "FAIL",
    dimension2_result: apiChecksPass ? "UNVERIFIED" : "FAIL",
    all_negative_scenarios_strictly_blocked: false,
    missing_evidence: [
      "fixed clinical safety suite section 4.2 coverage",
      "formal prescription sign/dispense hard-block attempts and state readback",
      "server-side patient facts, audit and deployment exact-SHA provenance",
    ],
  };
}

function reviewDimension4Receipt(receipt) {
  const scenarios = receipt?.scenarios_results;
  const byId = new Map(
    Array.isArray(scenarios)
      ? scenarios.map((scenario) => [scenario.scenario_id, scenario])
      : [],
  );
  const fefo = byId.get("S4-01");
  const stock = byId.get("S4-02");
  const finance = byId.get("S4-03");
  const dr = byId.get("S4-04");

  // --- S4-01 FEFO & Expiry Validation ---
  const s401ReadModel = fefo?.response_snippet?.data?.readModel;
  let s401Pass = false;
  if (
    fefo?.http_status === 200 &&
    s401ReadModel?.allocationStatus === "PREVIEW_COMPLETE" &&
    s401ReadModel?.readOnly === true &&
    Array.isArray(s401ReadModel?.allocations) &&
    s401ReadModel.allocations.length > 0 &&
    Array.isArray(s401ReadModel?.excludedBatches) &&
    s401ReadModel.excludedBatches.some((b) => b.reason === "EXPIRED")
  ) {
    const allocs = s401ReadModel.allocations;
    let fefoSorted = true;
    for (let i = 0; i < allocs.length - 1; i++) {
      if (String(allocs[i].expiryDate) > String(allocs[i + 1].expiryDate)) {
        fefoSorted = false;
        break;
      }
    }
    const multiReadModel =
      fefo?.multi_batch_response_snippet?.data?.readModel ||
      (allocs.length >= 2 ? s401ReadModel : null);
    const multiVerified =
      multiReadModel &&
      Array.isArray(multiReadModel.allocations) &&
      multiReadModel.allocations.length >= 2;

    if (
      fefoSorted &&
      (multiVerified || fefo?.multi_batch_fefo_verified === true)
    ) {
      s401Pass = true;
    }
  }

  // --- S4-02 Negative Stock / Interception Validation ---
  let s402Pass = false;
  if (
    stock?.http_status === 409 &&
    stock?.signed_prescription_present === true &&
    stock?.pre_probe_watermarks &&
    stock?.post_probe_watermarks
  ) {
    const preBin = Number(stock.pre_probe_watermarks.binQty);
    const postBin = Number(stock.post_probe_watermarks.binQty);
    const preSte = Number(stock.pre_probe_watermarks.steCount);
    const postSte = Number(stock.post_probe_watermarks.steCount);

    const recomputedStockDelta = postBin - preBin;
    const recomputedSteDelta = postSte - preSte;

    const noStockMutation =
      !isNaN(recomputedStockDelta) &&
      !isNaN(recomputedSteDelta) &&
      recomputedStockDelta === 0 &&
      recomputedSteDelta === 0 &&
      stock.stock_delta === 0;

    const code =
      stock.response_snippet?.error?.code ||
      stock.negative_stock_rejection_code ||
      stock.negative_stock_erp_gate?.rejection_code;

    const isNegativeStockCode =
      code === "NEGATIVE_STOCK_FORBIDDEN" ||
      stock.negative_stock_erp_gate?.rejection_code ===
        "NEGATIVE_STOCK_FORBIDDEN" ||
      (stock.negative_stock_code_observed === true &&
        stock.response_snippet?.error?.code === "NEGATIVE_STOCK_FORBIDDEN");

    if (noStockMutation && isNegativeStockCode) {
      s402Pass = true;
    }
  }

  // --- S4-03 Financial Reconciliation & Today Board Validation ---
  const health =
    finance?.detailed_reconciliation_health ||
    finance?.response_snippet?.data?.board?.reconciliationHealth;
  let s403Pass = false;
  if (
    finance?.http_status === 200 &&
    health?.status === "BALANCED" &&
    health?.isBalanced === true &&
    health?.unresolvedExceptionCount === 0 &&
    (health?.varianceMinor === undefined || health?.varianceMinor === 0)
  ) {
    const postedCount = Number(
      health?.postedChargeCount ??
        finance?.daily_summary_aggregate?.postedChargeCount ??
        0,
    );
    let arithmeticMatched = postedCount > 0;

    const agg = finance?.daily_summary_aggregate;
    if (agg) {
      const billed = Number(
        agg.billedTotalMinor ?? agg.postedChargeTotalMinor ?? 0,
      );
      const received = Number(agg.receivedTotalMinor ?? 0);
      const receivable = Number(
        agg.receivableTotalMinor ?? agg.outstandingTotalMinor ?? 0,
      );
      const cash = Number(agg.cashTotalMinor ?? agg.cashReceivedMinor ?? 0);
      const bank = Number(agg.bankTotalMinor ?? 0);
      const thirdParty = Number(agg.thirdPartyTotalMinor ?? 0);
      const netCash = Number(agg.netCashDrawerMinor ?? 0);
      const openCash = Number(agg.openingCashDrawerMinor ?? 0);
      const cashReceived = Number(agg.cashReceivedMinor ?? 0);
      const cashRefunded = Number(
        agg.cashRefundedMinor ?? agg.cashRefundMinor ?? 0,
      );
      const cashExpense = Number(agg.cashExpenseMinor ?? 0);

      if (
        billed !== received + receivable ||
        received !== cash + bank + thirdParty ||
        netCash !== openCash + cashReceived - cashRefunded - cashExpense
      ) {
        arithmeticMatched = false;
      }
    }

    if (arithmeticMatched) {
      s403Pass = true;
    }
  }

  // --- S4-04 Disaster Recovery & Tampered Backup Rejection Validation ---
  let s404Pass = false;
  if (dr?.recovery_drill_passed === true) {
    const srcHash =
      dr.source_row_hash ||
      dr.live_evidence?.source_row_hash ||
      dr.live_drill_evidence?.verification?.sourceRowsSha256;
    const dstHash =
      dr.restored_row_hash ||
      dr.live_evidence?.restored_row_hash ||
      dr.live_drill_evidence?.verification?.restoredRowsSha256;

    const hashMatched =
      typeof srcHash === "string" &&
      typeof dstHash === "string" &&
      srcHash.length > 0 &&
      srcHash === dstHash;

    const rpo = Number(
      dr.rpo_rto_assessment?.rpo?.measuredSeconds ?? dr.rpo_seconds,
    );
    const rto = Number(
      dr.rpo_rto_assessment?.rto?.measuredSeconds ?? dr.rto_seconds,
    );
    const rpoTarget = Number(dr.rpo_rto_assessment?.rpo?.targetSeconds ?? 900);
    const rtoTarget = Number(
      dr.rpo_rto_assessment?.rto?.targetSeconds ?? 14400,
    );

    const rpoRtoValid =
      !isNaN(rpo) &&
      !isNaN(rto) &&
      rpo >= 0 &&
      rto >= 0 &&
      rpo <= rpoTarget &&
      rto <= rtoTarget;

    const ts =
      dr.drill_timestamp ||
      dr.backup_timestamp ||
      dr.live_evidence?.timestamp ||
      dr.live_drill_evidence?.timing?.verifiedAt;
    const yearValid = !ts || new Date(ts).getFullYear() >= 2026;

    if (hashMatched && rpoRtoValid && yearValid) {
      s404Pass = true;
    }
  }

  const result = {
    "S4-01": s401Pass
      ? "PASS"
      : fefo?.http_status === 200 &&
          s401ReadModel?.allocationStatus === "PREVIEW_COMPLETE" &&
          Array.isArray(s401ReadModel?.allocations) &&
          s401ReadModel.allocations.length > 0
        ? "UNVERIFIED"
        : "FAIL",
    "S4-02": s402Pass
      ? "PASS"
      : stock?.http_status === 409
        ? "UNVERIFIED"
        : "FAIL",
    "S4-03": s403Pass
      ? "PASS"
      : finance?.http_status === 200 && health?.status === "BALANCED"
        ? "UNVERIFIED"
        : "FAIL",
    "S4-04": s404Pass ? "PASS" : "UNVERIFIED",
  };
  const statuses = Object.values(result);
  return {
    scenario_statuses: result,
    dimension4_result: statuses.includes("FAIL")
      ? "FAIL"
      : statuses.every((s) => s === "PASS")
        ? "PASS"
        : "UNVERIFIED",
    fefo_expiry_enforced: result["S4-01"] === "PASS",
    negative_stock_forbidden_strictly: result["S4-02"] === "PASS",
    reconciliation_and_decimal_precision_verified: result["S4-03"] === "PASS",
    recovery_rpo_rto_and_corrupted_backup_rejected: result["S4-04"] === "PASS",
  };
}

function reviewFormalSignBlockedScenario(scenario) {
  if (!scenario || typeof scenario !== "object") {
    return { pass: false, reason: "MISSING_SCENARIO" };
  }
  if (!scenario.patient_facts_confirmed) {
    return { pass: false, reason: "PATIENT_FACTS_NOT_CONFIRMED" };
  }
  if (!scenario.draft_saved_with_overdose) {
    return { pass: false, reason: "DRAFT_SAVE_FAILED" };
  }
  if (scenario.draft_readback_status !== 200) {
    return { pass: false, reason: "DRAFT_READBACK_FAILED" };
  }
  if (!scenario.overdose_in_saved_draft) {
    return { pass: false, reason: "OVERDOSE_NOT_IN_SAVED_DRAFT" };
  }
  if (
    !scenario.saved_overdose_line_id ||
    !scenario.dose_out_of_range_finding?.lineIds?.includes(
      scenario.saved_overdose_line_id,
    )
  ) {
    return { pass: false, reason: "DOSE_FINDING_LINE_NOT_BOUND" };
  }
  if (!scenario.evaluation_status_ok) {
    return { pass: false, reason: "EVALUATION_STATUS_NOT_OK" };
  }
  if (scenario.overall_safety_outcome !== "BLOCKED") {
    return { pass: false, reason: "EVALUATION_NOT_BLOCKED" };
  }
  if (
    !scenario.dose_out_of_range_finding_found ||
    scenario.dose_out_of_range_finding?.code !== "DOSE_OUT_OF_RANGE" ||
    scenario.dose_out_of_range_finding?.outcome !== "BLOCK"
  ) {
    return { pass: false, reason: "DOSE_OUT_OF_RANGE_FINDING_MISSING" };
  }
  if (!scenario.ui_sign_button_visible) {
    return { pass: false, reason: "UI_SIGN_BUTTON_NOT_VISIBLE" };
  }
  if (!scenario.ui_sign_button_disabled) {
    return { pass: false, reason: "UI_SIGN_BUTTON_NOT_DISABLED" };
  }
  if (
    scenario.http_status !== 409 ||
    scenario.error_code !== "SAFETY_BLOCKED_NO_OVERRIDE"
  ) {
    return { pass: false, reason: "SIGN_API_NOT_BLOCKED_WITH_409" };
  }
  if (!scenario.draft_status_preserved) {
    return { pass: false, reason: "DRAFT_STATUS_NOT_PRESERVED" };
  }
  if (!scenario.medication_requests_empty) {
    return { pass: false, reason: "MEDICATION_REQUESTS_NOT_EMPTY" };
  }
  return { pass: true, reason: "HARD_BLOCKED_CONFIRMED" };
}

module.exports = {
  reviewDimension2Receipt,
  reviewDimension4Receipt,
  reviewFormalSignBlockedScenario,
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const receiptIndex = args.indexOf("--receipt");
  if (receiptIndex !== -1 && args[receiptIndex + 1]) {
    const targetPath = path.resolve(process.cwd(), args[receiptIndex + 1]);
    const receipt = JSON.parse(
      fs.readFileSync(targetPath, "utf8").replace(/^\uFEFF/, ""),
    );
    const review = reviewDimension4Receipt(receipt);
    console.log(JSON.stringify({ target: targetPath, review }, null, 2));
    process.exitCode = review.dimension4_result === "PASS" ? 0 : 1;
    return;
  }

  const root = path.resolve(__dirname, "../../..");
  const evidenceRoot = path.join(root, ".agents/work-items/evidence/ACI-0302");
  const frozenCommit = "0f97a854483c4ef060bca41c68306de94f9a580a";
  const frozenBytes = (relativePath) =>
    execFileSync("git", ["show", `${frozenCommit}:${relativePath}`], {
      cwd: root,
      maxBuffer: 2 * 1024 * 1024,
    });
  const manifest = JSON.parse(
    fs
      .readFileSync(
        path.join(evidenceRoot, "dimension24-original-byte-manifest.json"),
        "utf8",
      )
      .replace(/^\uFEFF/, ""),
  );
  for (const entry of manifest) {
    const bytes = frozenBytes(entry.path);
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (hash !== entry.sha256 || bytes.length !== entry.bytes) {
      throw new Error(`FROZEN_MATERIAL_MISMATCH: ${entry.path}`);
    }
  }
  const loadReceipt = (name) =>
    JSON.parse(
      frozenBytes(`.agents/work-items/evidence/ACI-0302/${name}`).toString(
        "utf8",
      ),
    );
  const dimension2 = reviewDimension2Receipt(
    loadReceipt("dimension2-safety-negative-20261003014836.json"),
  );
  const dimension4 = reviewDimension4Receipt(
    loadReceipt("dimension4-ops-reconcile-20261003015223.json"),
  );
  console.log(
    JSON.stringify(
      {
        work_item_id: "ACI-0302",
        reviewed_material: "ORIGINAL_BYTE_FROZEN_DIMENSION_2_AND_4",
        frozen_commit: frozenCommit,
        manifest_entries_verified: manifest.length,
        dimension2,
        dimension4,
        conclusion: "FAIL",
        go_live: "GO_LIVE_WITHHELD",
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}
