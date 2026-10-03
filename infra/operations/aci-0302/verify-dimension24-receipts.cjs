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
  const readModel = fefo?.response_snippet?.data?.readModel;
  const health =
    finance?.detailed_reconciliation_health ||
    finance?.response_snippet?.data?.board?.reconciliationHealth;

  const s401Pass =
    fefo?.http_status === 200 &&
    readModel?.allocationStatus === "PREVIEW_COMPLETE" &&
    readModel?.readOnly === true &&
    fefo?.multi_batch_fefo_verified === true &&
    fefo?.expired_batch_excluded === true;

  const s402Pass =
    stock?.http_status === 409 &&
    (stock?.response_snippet?.error?.code === "NEGATIVE_STOCK_FORBIDDEN" ||
      stock?.response_snippet?.error?.code === "QUANTITY_EXCEEDS_REMAINING") &&
    stock?.signed_prescription_present === true &&
    stock?.negative_stock_prevented === true;

  const s403Pass =
    finance?.http_status === 200 &&
    finance?.daily_summary_arithmetic_matched === true &&
    health?.status === "BALANCED" &&
    health?.isBalanced === true &&
    health?.unresolvedExceptionCount === 0 &&
    (Number(health?.postedChargeCount) > 0 ||
      Number(finance?.daily_summary_aggregate?.postedChargeCount) > 0);

  const s404Pass =
    dr?.recovery_drill_passed === true &&
    dr?.rpo_rto_assessment?.rpo?.passed === true &&
    dr?.rpo_rto_assessment?.rto?.passed === true &&
    dr?.rpo_rto_assessment?.status !== "NOT_MEASURED";

  const result = {
    "S4-01": s401Pass
      ? "PASS"
      : fefo?.http_status === 200 &&
          readModel?.allocationStatus === "PREVIEW_COMPLETE" &&
          readModel?.readOnly === true
        ? "UNVERIFIED"
        : "FAIL",
    "S4-02": s402Pass
      ? "PASS"
      : stock?.http_status === 409 &&
          (stock?.response_snippet?.error?.code ===
            "NEGATIVE_STOCK_FORBIDDEN" ||
            stock?.response_snippet?.error?.code ===
              "QUANTITY_EXCEEDS_REMAINING")
        ? "UNVERIFIED"
        : "FAIL",
    "S4-03": s403Pass
      ? "PASS"
      : finance?.http_status === 200 &&
          health?.status === "BALANCED" &&
          health?.isBalanced === true &&
          health?.unresolvedExceptionCount === 0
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
