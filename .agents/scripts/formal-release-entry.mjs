import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalHash } from "./request-fulfillment.mjs";
import { git, readRef, sha256, requireGate } from "./release-gate.mjs";
import { validateFormalRegistry } from "./formal-scope-registry.mjs";
import { historicalCorrectionPreflight } from "./historical-acceptance-correction.mjs";
import {
  validateFormalSelectorCandidate,
  activeFormalSelectorScope,
} from "./formal-scope-compatibility.mjs";

export const entryPath =
  ".agents/work-items/evidence/ACI-0384/release-entry.json";
const keys = [
  "schema_version",
  "work_item_id",
  "registry_acceptance_ref",
  "formal_registry_ref",
  "original_selector_snapshot_ref",
  "expected_entry_acceptance_path",
  "historical_principal",
  "historical_owner_correction_ref",
  "activation_authorized",
  "go_live",
  "integrity_sha256",
];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function assertOwnAcceptanceDeclaration(own, report) {
  requireGate(
    own.work_item_id === "ACI-0384" &&
      own.acceptance_type === "OWNER_FINAL_ACCEPTANCE" &&
      own.acceptance_granted === true &&
      own.acceptance_principal === "project_owner@ai-clinic-os" &&
      typeof own.implementation_principal === "string" &&
      typeof own.validation_principal === "string" &&
      /^[a-z0-9_-]+@[a-z0-9_.-]+$/.test(own.implementation_principal) &&
      /^[a-z0-9_-]+@[a-z0-9_.-]+$/.test(own.validation_principal) &&
      own.implementation_principal !== own.validation_principal &&
      ![own.implementation_principal, own.validation_principal].includes(
        own.acceptance_principal,
      ) &&
      report.work_item_id === own.work_item_id &&
      report.report_id === own.accepted_candidate.validation_report &&
      report.commit_or_tree_ref === own.accepted_candidate.commit_sha &&
      report.implementation_principal === own.implementation_principal &&
      report.validation_principal === own.validation_principal &&
      report.conclusion === "PASS" &&
      report.results?.length > 0 &&
      own.acceptance_id === "AP-038401" &&
      own.acceptance_scope === "FORMAL_RELEASE_ENTRY_PRECONDITION_ONLY" &&
      own.gate_result === "PASS" &&
      own.final_owner_decision === "ACCEPTED" &&
      own.activation_authorized === false &&
      own.clinical_activation_authorized === false &&
      own.deployment_authorized === false &&
      own.merge_authorized === false &&
      own.go_live === "WITHHELD" &&
      own.historical_principal === "DISPUTED" &&
      own.historical_owner_correction === "NOT_GRANTED" &&
      own.accepted_candidate.commit_sha ===
        "8653d0e3bb028aa212f83115f0bdc0c6eb81b737" &&
      own.accepted_candidate.parent_sha ===
        "fbfac69a6958341d5eedc40960bec70bc3b54a73" &&
      own.accepted_candidate.review_base_sha ===
        own.accepted_candidate.parent_sha &&
      own.accepted_candidate.tree_sha ===
        "bd7e7b8625f35e9cbb3eb28b53423e135216ec9e" &&
      report.report_id === "VR-038401" &&
      canonicalHash(report) ===
        "d52d9955edd2d49cda50190dc3c8a63986503c741ba59cd59cfc34b934b8704c",
    "FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE",
  );
  // Only the exact independently reviewed entry's historical release block is
  // outside this acceptance scope. The original FAIL remains a release blocker.
  const failures = report.results.filter((r) => r.status !== "PASS");
  requireGate(
    failures.length === 1 &&
      failures[0].status === "FAIL" &&
      failures[0].command ===
        "Historical release activation and ACI-0305 corrective signature remain blocked; this entry PASS does not activate, merge, or deploy" &&
      same(failures, own.scoped_out_results),
    "FORMAL_ENTRY_OWN_RETAINED_FAILURE",
  );
}
function controlled(root, ref) {
  const value = JSON.parse(readRef(root, ref));
  requireGate(
    canonicalHash(value) === value.integrity_sha256,
    "FORMAL_ENTRY_AUTHORITY_HASH",
  );
  return value;
}

export function validateReleaseEntry(root, entry) {
  requireGate(
    same(Object.keys(entry).sort(), keys.slice().sort()) &&
      entry.schema_version === "1.0.0" &&
      entry.work_item_id === "ACI-0384",
    "FORMAL_ENTRY_SHAPE",
  );
  requireGate(
    canonicalHash(entry) === entry.integrity_sha256,
    "FORMAL_ENTRY_HASH",
  );
  requireGate(
    entry.activation_authorized === false && entry.go_live === "WITHHELD",
    "FORMAL_ENTRY_CANNOT_SELF_ACTIVATE",
  );
  const ap = controlled(root, entry.registry_acceptance_ref);
  requireGate(
    ap.work_item_id === "ACI-0383" &&
      ap.acceptance_id === "AP-038301" &&
      ap.acceptance_granted === true &&
      ap.acceptance_principal === "project_owner@ai-clinic-os" &&
      ap.acceptance_scope === "FORMAL_SCOPE_REGISTRY_CONSTRUCTION_ONLY" &&
      ap.activation_authorized === false &&
      ap.clinical_activation_authorized === false &&
      ap.go_live === "WITHHELD",
    "FORMAL_ENTRY_REGISTRY_ACCEPTANCE",
  );
  const vr = controlled(root, ap.accepted_validation_chain[0]);
  requireGate(
    vr.conclusion === "PASS" &&
      vr.report_id === ap.accepted_candidate.validation_report &&
      vr.commit_or_tree_ref === ap.accepted_candidate.commit_sha &&
      vr.implementation_principal === ap.implementation_principal &&
      vr.validation_principal === ap.validation_principal &&
      vr.validation_principal !== vr.implementation_principal,
    "FORMAL_ENTRY_INDEPENDENT_REVIEW",
  );
  const failures = vr.results.filter((r) => r.status !== "PASS");
  requireGate(
    failures.length === 1 &&
      failures[0].status === "FAIL" &&
      failures[0].command ===
        "Historical release activation stays blocked at SCOPE_UNKNOWN_BEHAVIOR_PATH; this registry structure PASS does not accept or activate it" &&
      same(failures, ap.scoped_out_results),
    "FORMAL_ENTRY_RETAINED_FAILURE",
  );
  for (const ref of [
    ap.authorization_source_ref,
    ...ap.accepted_raw_evidence_refs,
    ...vr.evidence,
  ])
    readRef(root, ref);
  requireGate(
    same(entry.formal_registry_ref, ap.accepted_registry_ref),
    "FORMAL_ENTRY_REGISTRY_BINDING",
  );
  const registryBytes = readRef(root, entry.formal_registry_ref);
  requireGate(
    sha256(
      git(
        root,
        "show",
        ap.accepted_candidate.commit_sha +
          ":" +
          entry.formal_registry_ref.uri.slice(7),
      ),
    ) === sha256(registryBytes),
    "FORMAL_ENTRY_REGISTRY_NOT_ACCEPTED",
  );
  requireGate(
    git(root, "rev-parse", ap.accepted_candidate.commit_sha + "^{tree}")
      .toString()
      .trim() === ap.accepted_candidate.tree_sha,
    "FORMAL_ENTRY_ACCEPTED_TREE",
  );
  const freezePath =
    ".agents/work-items/evidence/ACI-0383-accepted-freeze.json";
  const freeze = controlled(root, {
    uri: "repo://" + freezePath,
    integrity_sha256: sha256(fs.readFileSync(path.join(root, freezePath))),
  });
  requireGate(
    freeze.candidate_sha === ap.accepted_candidate.commit_sha &&
      same(freeze.owner_acceptance_ref, entry.registry_acceptance_ref) &&
      git(root, "rev-parse", freeze.tag + "^{commit}")
        .toString()
        .trim() === ap.accepted_candidate.commit_sha,
    "FORMAL_ENTRY_REGISTRY_FREEZE",
  );
  const registry = JSON.parse(registryBytes);
  const registryProof = validateFormalRegistry(root, registry);
  const snapshot = readRef(root, entry.original_selector_snapshot_ref);
  requireGate(
    sha256(
      git(
        root,
        "show",
        ap.accepted_candidate.commit_sha +
          ":.agents/work-items/evidence/accepted-scope-active.json",
      ),
    ) === sha256(snapshot),
    "FORMAL_ENTRY_ORIGINAL_SELECTOR",
  );
  requireGate(
    entry.expected_entry_acceptance_path ===
      ".agents/work-items/approvals/ACI-0384-owner-final-acceptance.json",
    "FORMAL_ENTRY_SELF_APPROVAL_PATH",
  );
  requireGate(
    entry.historical_principal ===
      registry.historical_reconciliations[0].implementation_principal_status &&
      entry.historical_principal === "DISPUTED" &&
      entry.historical_owner_correction_ref === null,
    "FORMAL_ENTRY_FALSE_HISTORICAL_CLOSURE",
  );
  const historicalCorrection = historicalCorrectionPreflight(root);
  const blockers = [...historicalCorrection.blockers];
  const ownPath = path.join(root, entry.expected_entry_acceptance_path);
  if (!fs.existsSync(ownPath))
    blockers.push("ENTRY_OWN_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE_REQUIRED");
  else {
    // Mere file presence cannot satisfy this new control's own acceptance.
    const own = controlled(root, {
      uri: "repo://" + entry.expected_entry_acceptance_path,
      integrity_sha256: sha256(fs.readFileSync(ownPath)),
    });
    const ownReport = controlled(root, own.accepted_validation_chain[0]);
    assertOwnAcceptanceDeclaration(own, ownReport);
    for (const ref of [
      own.authorization_source_ref,
      ...own.accepted_raw_evidence_refs,
      ...ownReport.evidence,
      ...ownReport.results.map((r) => r.evidence_ref),
    ])
      readRef(root, ref);
    const ownFreezePath =
      ".agents/work-items/evidence/ACI-0384-accepted-freeze.json";
    const ownFreeze = controlled(root, {
      uri: "repo://" + ownFreezePath,
      integrity_sha256: sha256(fs.readFileSync(path.join(root, ownFreezePath))),
    });
    requireGate(
      ownFreeze.candidate_sha === own.accepted_candidate.commit_sha &&
        ownFreeze.acceptance_id === own.acceptance_id &&
        ownFreeze.owner_acceptance_ref.uri ===
          "repo://" + entry.expected_entry_acceptance_path &&
        ownFreeze.owner_acceptance_ref.integrity_sha256 ===
          sha256(fs.readFileSync(ownPath)) &&
        git(root, "rev-parse", ownFreeze.tag + "^{commit}")
          .toString()
          .trim() === own.accepted_candidate.commit_sha,
      "FORMAL_ENTRY_OWN_ACCEPTED_FREEZE",
    );
    const ownPin = controlled(root, ownFreeze.candidate_pin_ref);
    requireGate(
      ownPin.candidate_sha === own.accepted_candidate.commit_sha &&
        ownPin.tree_sha === own.accepted_candidate.tree_sha &&
        same(ownPin.path_bindings, own.accepted_path_bindings),
      "FORMAL_ENTRY_OWN_ACCEPTED_PIN",
    );
    requireGate(
      git(root, "rev-parse", own.accepted_candidate.commit_sha + "^{tree}")
        .toString()
        .trim() === own.accepted_candidate.tree_sha,
      "FORMAL_ENTRY_OWN_ACCEPTED_TREE",
    );
    requireGate(
      sha256(
        git(root, "show", own.accepted_candidate.commit_sha + ":" + entryPath),
      ) === sha256(Buffer.from(JSON.stringify(entry, null, 2) + "\n")),
      "FORMAL_ENTRY_OWN_ACCEPTED_BYTES",
    );
    requireGate(
      own.accepted_entry_ref?.uri === "repo://" + entryPath &&
        sha256(readRef(root, own.accepted_entry_ref)) ===
          sha256(
            git(
              root,
              "show",
              own.accepted_candidate.commit_sha + ":" + entryPath,
            ),
          ),
      "FORMAL_ENTRY_OWN_ENTRY_BINDING",
    );
  }
  const active = JSON.parse(
    fs.readFileSync(
      path.join(root, ".agents/work-items/evidence/accepted-scope-active.json"),
    ),
  );
  if (active.schema_version === "3.0.0") {
    const source = git(root, "rev-parse", "HEAD").toString().trim();
    const proof = validateFormalSelectorCandidate(root, source, active);
    requireGate(
      same(active.registry_ref, entry.formal_registry_ref),
      "FORMAL_ENTRY_COMPAT_REGISTRY_BINDING",
    );
    // AP038701 satisfies only the previously missing 0387 code acceptance.
    requireGate(
      proof.control_chain.at(-1).work_item_id === "ACI-0387",
      "FORMAL_ENTRY_PRIOR_CONTROLLER_ACCEPTANCE",
    );
    const at = blockers.indexOf(
      "HISTORICAL_CORRECTION_ENTRY_SUCCESSOR_ACCEPTANCE_REQUIRED",
    );
    if (at >= 0) blockers.splice(at, 1);
    if (active.activation_acceptance_ref === null)
      blockers.push("FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE");
    else activeFormalSelectorScope(root, source, active);
  } else if (!same(active.registry_ref, entry.formal_registry_ref))
    blockers.push("FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR");
  return {
    registry: registryProof,
    registry_acceptance: ap.acceptance_id,
    historical_correction: historicalCorrection,
    blockers,
    release_authorized: false,
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const proof = validateReleaseEntry(
      process.cwd(),
      JSON.parse(fs.readFileSync(entryPath)),
    );
    if (!process.argv.includes("--validate-contract"))
      throw new Error("FORMAL_RELEASE_BLOCKED " + proof.blockers.join(","));
    console.log("FORMAL_RELEASE_ENTRY_CONTRACT=PASS " + JSON.stringify(proof));
  } catch (error) {
    console.error("FORMAL_RELEASE_ENTRY=FAIL " + error.message);
    process.exitCode = 1;
  }
}
