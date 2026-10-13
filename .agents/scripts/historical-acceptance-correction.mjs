import fs from "node:fs";
import path from "node:path";
import { canonicalHash } from "./request-fulfillment.mjs";
import { git, readRef, requireGate } from "./release-gate.mjs";

export const correctionPath =
  ".agents/work-items/approvals/ACI-0305-owner-correction-ACI0387.json";
export const draftPath =
  ".agents/work-items/evidence/ACI-0387/AP-030501-correction-draft.json";
export const signaturePath =
  ".agents/work-items/evidence/ACI-0387/owner-correction-authorization.json";
const keys = [
  "schema_version",
  "receipt_id",
  "work_item_id",
  "original_work_item_id",
  "record_type",
  "correction_scope",
  "acceptance_principal",
  "recording_clerk",
  "acceptance_granted",
  "owner_signed_at",
  "owner_signature_ref",
  "independent_report_ref",
  "responsibility_reconciliation_ref",
  "prior_hash_reconciliation_ref",
  "original_acceptance_ref",
  "original_vr030503_ref",
  "original_vr030504_ref",
  "layers",
  "canonical_digests",
  "originals_preserved",
  "original_failures_preserved",
  "historical_host_integration_verified",
  "clinical_activation_authorized",
  "release_authorized",
  "merge_authorized",
  "deployment_authorized",
  "go_live",
  "integrity_sha256",
];
const same = (a, b) =>
  canonicalHash({ value: a }) === canonicalHash({ value: b });
const layers = [
  {
    scope: "CUMULATIVE_BUSINESS_RECORD",
    baseline_sha: "97a734c615b9440aafc01fecb75cb0ebd204b450",
    candidate_sha: "192b209dfd6917a3b2e0471c3a758bd34539666a",
    path_count: 24,
    implementation_principal: "antigravity@host",
    validation_principal: "copilot@host",
  },
  {
    scope: "R4_DOCUMENT_EVIDENCE_GRADE_REPAIR",
    parent_sha: "192b209dfd6917a3b2e0471c3a758bd34539666a",
    candidate_sha: "5241d38daf69911cfe85b287cb1ff542851daf74",
    changed_paths: [
      "docs/governance/LIVE-DOCTOR-WALKTHROUGH-TOOTHACHE-REPORT-2026-10-05.md",
    ],
    implementation_principal: "codex@host",
    validation_principal: "copilot@host",
  },
];
const refs = {
  responsibility_reconciliation_ref: [
    ".agents/work-items/evidence/ACI-0386-VR-038601/aci0305-reconciliation.md",
    "a020c5fdbbb3012509e0ad803fbe14cb60557614afdcbec0a4053033d8e626aa",
  ],
  prior_hash_reconciliation_ref: [
    ".agents/work-items/evidence/ACI-0382-VR-038201/aci0305-reconciliation.md",
    "5f07b11a9b76b3c682741df33fc4f192d02fc7f69caf9d6f3a5340c73b617827",
  ],
  original_acceptance_ref: [
    ".agents/work-items/evidence/ACI-0386/aci0305-original-ap030501.json",
    "e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1",
  ],
  original_vr030503_ref: [
    ".agents/work-items/evidence/ACI-0386/aci0305-original-vr030503.json",
    "1b68d84ea5b751a3d32186a9163f704da970682f7038406d3634ab24534f4c19",
  ],
  original_vr030504_ref: [
    ".agents/work-items/evidence/ACI-0386/aci0305-original-vr030504.json",
    "d087c8fa72299712f1a50363dd06dcb1c034ad6b8a52d78758a2c13de832b215",
  ],
};
export function correctionFactsHash(receipt) {
  const facts = { ...receipt };
  for (const key of [
    "integrity_sha256",
    "acceptance_granted",
    "owner_signed_at",
    "owner_signature_ref",
  ])
    delete facts[key];
  return canonicalHash({ correction_facts: facts });
}
export function validateHistoricalCorrectionFacts(root, receipt) {
  requireGate(
    same(Object.keys(receipt).sort(), keys.slice().sort()) &&
      receipt.schema_version === "1.0.0" &&
      receipt.receipt_id === "AP-030501-CORRECTION-ACI0387" &&
      receipt.work_item_id === "ACI-0387" &&
      receipt.original_work_item_id === "ACI-0305" &&
      receipt.record_type === "OWNER_HISTORICAL_ACCEPTANCE_CORRECTION" &&
      receipt.correction_scope ===
        "RECORDED_IMPLEMENTATION_LAYERS_AND_CANONICAL_DIGESTS_ONLY" &&
      receipt.acceptance_principal === "project_owner@ai-clinic-os" &&
      receipt.recording_clerk === "codex@host",
    "HISTORICAL_CORRECTION_SHAPE",
  );
  requireGate(
    canonicalHash(receipt) === receipt.integrity_sha256,
    "HISTORICAL_CORRECTION_HASH",
  );
  requireGate(
    receipt.originals_preserved === true &&
      receipt.original_failures_preserved === true &&
      receipt.historical_host_integration_verified === false &&
      receipt.clinical_activation_authorized === false &&
      receipt.release_authorized === false &&
      receipt.merge_authorized === false &&
      receipt.deployment_authorized === false &&
      receipt.go_live === "WITHHELD",
    "HISTORICAL_CORRECTION_NO_AUTHORITY_EXPANSION",
  );
  requireGate(
    same(receipt.layers, layers),
    "HISTORICAL_CORRECTION_RECORDED_LAYERS",
  );
  requireGate(
    receipt.independent_report_ref?.uri ===
      "repo://.agents/work-items/validation-reports/ACI-0386-VR-038601.json",
    "HISTORICAL_CORRECTION_REVIEW_PATH",
  );
  const review = JSON.parse(readRef(root, receipt.independent_report_ref));
  requireGate(
    canonicalHash(review) ===
      "d7a384cc379e2456c3a8bd032cb74fcfa612d0fac73becc19e9878f605693d30" &&
      review.integrity_sha256 === canonicalHash(review) &&
      review.conclusion === "PASS" &&
      review.implementation_principal === "codex@host" &&
      review.validation_principal === "cursor@host",
    "HISTORICAL_CORRECTION_INDEPENDENT_REVIEW",
  );
  for (const [key, [name, digest]] of Object.entries(refs)) {
    requireGate(
      same(receipt[key], { uri: "repo://" + name, integrity_sha256: digest }),
      "HISTORICAL_CORRECTION_ORIGINAL_REFERENCE",
    );
    readRef(root, receipt[key]);
  }
  const ap = JSON.parse(readRef(root, receipt.original_acceptance_ref));
  const vr3 = JSON.parse(readRef(root, receipt.original_vr030503_ref));
  const vr4 = JSON.parse(readRef(root, receipt.original_vr030504_ref));
  // Supplemental digests describe immutable original bytes. Never replace an
  // old placeholder or convert its retained FAIL / NOT_RUN into integration PASS.
  requireGate(
    same(receipt.canonical_digests, {
      original_ap030501: canonicalHash(ap),
      original_vr030504: canonicalHash(vr4),
    }) &&
      canonicalHash(ap) ===
        "c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10" &&
      canonicalHash(vr4) ===
        "8433e0dc85e502f35a538ad7e3fac66d40bbe19484cdd545dad40a4d83e20036",
    "HISTORICAL_CORRECTION_CANONICAL_SUPPLEMENT",
  );
  requireGate(
    vr3.conclusion === "FAIL" &&
      vr3.implementation_principal === "antigravity@host" &&
      vr3.results.some((r) => r.status === "FAIL") &&
      vr3.results.some((r) => r.status === "NOT_RUN") &&
      vr4.conclusion === "PASS" &&
      vr4.implementation_principal === "codex@host" &&
      vr3.validation_principal === "copilot@host" &&
      vr4.validation_principal === "copilot@host" &&
      ap.accepted_candidate.commit_sha === layers[1].candidate_sha,
    "HISTORICAL_CORRECTION_ORIGINAL_GRADES",
  );
  const changed = git(
    root,
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    layers[1].parent_sha,
    layers[1].candidate_sha,
  )
    .toString()
    .split("\0")
    .filter(Boolean);
  requireGate(
    same(changed, layers[1].changed_paths) &&
      git(
        root,
        "diff",
        "--name-only",
        "-z",
        layers[0].baseline_sha,
        layers[0].candidate_sha,
      )
        .toString()
        .split("\0")
        .filter(Boolean).length === layers[0].path_count,
    "HISTORICAL_CORRECTION_EXACT_FRAMES",
  );
  return {
    facts: "CONFIRMED_TWO_RECORDED_SCOPES",
    historical_host_integration_verified: false,
    release_authorized: false,
  };
}
export function assertHistoricalCorrectionOwner(receipt, authorization) {
  requireGate(
    receipt.acceptance_granted === true &&
      typeof receipt.owner_signed_at === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        receipt.owner_signed_at,
      ) &&
      !Number.isNaN(Date.parse(receipt.owner_signed_at)) &&
      receipt.owner_signature_ref?.uri === "repo://" + signaturePath,
    "HISTORICAL_OWNER_CORRECTION_REQUIRED",
  );
  requireGate(
    same(
      Object.keys(authorization).sort(),
      [
        "schema_version",
        "principal",
        "recording_clerk",
        "source_kind",
        "decision",
        "receipt_id",
        "decided_at",
        "correction_facts_sha256",
        "user_text",
        "integrity_sha256",
      ].sort(),
    ) &&
      canonicalHash(authorization) === authorization.integrity_sha256 &&
      authorization.schema_version === "1.0.0" &&
      authorization.principal === "project_owner@ai-clinic-os" &&
      authorization.recording_clerk === "codex@host" &&
      authorization.source_kind === "DIRECT_HUMAN_CHAT_INSTRUCTION" &&
      authorization.decision === "APPROVE_HISTORICAL_RECORD_CORRECTION" &&
      authorization.receipt_id === receipt.receipt_id &&
      authorization.decided_at === receipt.owner_signed_at &&
      typeof authorization.user_text === "string" &&
      authorization.user_text.length > 0 &&
      authorization.correction_facts_sha256 === correctionFactsHash(receipt),
    "HISTORICAL_OWNER_CORRECTION_FACT_BINDING",
  );
}
export function validateHistoricalCorrection(root, receipt) {
  const proof = validateHistoricalCorrectionFacts(root, receipt);
  requireGate(
    receipt.acceptance_granted === true &&
      receipt.owner_signature_ref?.uri === "repo://" + signaturePath,
    "HISTORICAL_OWNER_CORRECTION_REQUIRED",
  );
  const authorization = JSON.parse(readRef(root, receipt.owner_signature_ref));
  assertHistoricalCorrectionOwner(receipt, authorization);
  return {
    ...proof,
    owner_correction: "GRANTED_FOR_RECORDED_SCOPE_SPLIT_ONLY",
  };
}
export function historicalCorrectionPreflight(root) {
  if (!fs.existsSync(path.join(root, correctionPath)))
    return {
      status: "NOT_GRANTED",
      blockers: [
        "HISTORICAL_IMPLEMENTATION_PRINCIPAL_DISPUTED",
        "HISTORICAL_OWNER_CORRECTIVE_SIGNATURE_REQUIRED",
      ],
      release_authorized: false,
    };
  const receipt = JSON.parse(fs.readFileSync(path.join(root, correctionPath)));
  const proof = validateHistoricalCorrection(root, receipt);
  return {
    ...proof,
    status: "OWNER_CORRECTED_TWO_RECORDED_SCOPES",
    // This new entry behavior must itself receive independent review/acceptance.
    blockers: ["HISTORICAL_CORRECTION_ENTRY_SUCCESSOR_ACCEPTANCE_REQUIRED"],
    release_authorized: false,
  };
}
