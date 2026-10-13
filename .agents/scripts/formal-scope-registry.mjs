import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  git,
  gitHashes,
  sha256,
  readRef,
  requireGate,
} from "./release-gate.mjs";

export const registryPath =
  ".agents/work-items/evidence/ACI-0383/formal-registry.json";
const schemaPath = ".agents/schemas/formal-scope-registry.schema.json";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const controlled = (root, ref) => {
  const value = JSON.parse(readRef(root, ref));
  requireGate(
    canonicalHash(value) === value.integrity_sha256,
    "FORMAL_SCOPE_SELF_HASH",
  );
  return value;
};

// Only the subset actually used by the checked-in schema is supported.
function shape(value, schema, definitions) {
  if (schema.$ref)
    return shape(
      value,
      definitions[schema.$ref.split("/").at(-1)],
      definitions,
    );
  if (schema.anyOf) {
    requireGate(
      schema.anyOf.some((s) => {
        try {
          shape(value, s, definitions);
          return true;
        } catch {
          return false;
        }
      }),
      "FORMAL_SCOPE_SCHEMA",
    );
    return;
  }
  const type =
    value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  requireGate(!schema.type || schema.type === type, "FORMAL_SCOPE_SCHEMA");
  if ("const" in schema)
    requireGate(value === schema.const, "FORMAL_SCOPE_SCHEMA");
  if (schema.enum)
    requireGate(schema.enum.includes(value), "FORMAL_SCOPE_SCHEMA");
  if (type === "string" && schema.pattern)
    requireGate(new RegExp(schema.pattern).test(value), "FORMAL_SCOPE_SCHEMA");
  if (type === "array") {
    if (schema.minItems !== undefined)
      requireGate(value.length >= schema.minItems, "FORMAL_SCOPE_SCHEMA");
    if (schema.uniqueItems)
      requireGate(
        new Set(value.map((v) => JSON.stringify(v))).size === value.length,
        "FORMAL_SCOPE_SCHEMA",
      );
    if (schema.items)
      for (const item of value) shape(item, schema.items, definitions);
  }
  if (type === "object") {
    for (const key of schema.required || [])
      requireGate(key in value, "FORMAL_SCOPE_SCHEMA");
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key])
        shape(child, schema.properties[key], definitions);
      else if (schema.additionalProperties === false)
        throw new Error("FORMAL_SCOPE_SCHEMA");
      else if (typeof schema.additionalProperties === "object")
        shape(child, schema.additionalProperties, definitions);
    }
  }
}

export function validateFormalRegistry(root, registry) {
  const schemaBytes = fs.readFileSync(path.join(root, schemaPath));
  requireGate(
    registry.contract_ref?.uri === "repo://" + schemaPath &&
      registry.contract_ref.integrity_sha256 === sha256(schemaBytes),
    "FORMAL_SCOPE_CONTRACT_BYTES",
  );
  const schema = JSON.parse(schemaBytes);
  shape(registry, schema, schema.$defs);
  requireGate(
    canonicalHash(registry) === registry.integrity_sha256,
    "FORMAL_SCOPE_REGISTRY_HASH",
  );
  const ap = controlled(root, registry.source_acceptance_ref);
  requireGate(
    ap.work_item_id === "ACI-0382" &&
      ap.acceptance_id === "AP-038201" &&
      ap.acceptance_granted === true &&
      ap.acceptance_principal === "project_owner@ai-clinic-os" &&
      ap.accepted_candidate.commit_sha === registry.candidate_sha &&
      ap.accepted_candidate.tree_sha === registry.tree_sha,
    "FORMAL_SCOPE_SOURCE_ACCEPTANCE",
  );
  requireGate(
    ap.acceptance_scope ===
      "GOVERNANCE_PREPARATION_AND_ORIGINAL_ACCEPTED_TREE_BYTE_WITNESSES_ONLY" &&
      ap.activation_authorized === false &&
      ap.clinical_activation_authorized === false &&
      ap.go_live === "WITHHELD",
    "FORMAL_SCOPE_SOURCE_BOUNDARY",
  );
  const vr = controlled(root, ap.accepted_validation_chain[0]);
  requireGate(
    vr.conclusion === "PASS" &&
      vr.commit_or_tree_ref === registry.candidate_sha &&
      vr.report_id === ap.accepted_candidate.validation_report &&
      vr.implementation_principal === ap.implementation_principal &&
      vr.validation_principal === ap.validation_principal &&
      vr.validation_principal !== vr.implementation_principal,
    "FORMAL_SCOPE_INDEPENDENT_REVIEW",
  );
  const retained = vr.results.filter((r) => r.status !== "PASS");
  requireGate(
    retained.length === 1 &&
      retained[0].status === "FAIL" &&
      retained[0].command ===
        "Historical release activation stays blocked at SCOPE_UNKNOWN_BEHAVIOR_PATH; this preparation PASS does not lift it" &&
      same(retained, ap.scoped_out_results),
    "FORMAL_SCOPE_RETAINED_FAILURE",
  );
  for (const ref of [
    ap.authorization_source_ref,
    ...ap.accepted_raw_evidence_refs,
    ...vr.evidence,
  ])
    readRef(root, ref);
  requireGate(
    git(root, "rev-parse", registry.candidate_sha + "^{tree}")
      .toString()
      .trim() === registry.tree_sha,
    "FORMAL_SCOPE_SOURCE_TREE",
  );
  requireGate(
    same(registry.preparation_ref, ap.accepted_preparation_ref),
    "FORMAL_SCOPE_PREPARATION_BINDING",
  );
  const preparationBytes = readRef(root, registry.preparation_ref);
  requireGate(
    sha256(
      git(
        root,
        "show",
        registry.candidate_sha + ":" + registry.preparation_ref.uri.slice(7),
      ),
    ) === sha256(preparationBytes),
    "FORMAL_SCOPE_PREPARATION_NOT_ACCEPTED",
  );
  const prep = controlled(root, registry.preparation_ref);
  requireGate(
    same(registry.predecessor_registry_ref, prep.predecessor_registry_ref),
    "FORMAL_SCOPE_PREDECESSOR",
  );
  readRef(root, registry.predecessor_registry_ref);
  const freezePath =
    ".agents/work-items/evidence/ACI-0382-accepted-freeze.json";
  const frozenBytes = fs.readFileSync(path.join(root, freezePath));
  const freeze = controlled(root, {
    uri: "repo://" + freezePath,
    integrity_sha256: sha256(frozenBytes),
  });
  requireGate(
    freeze.candidate_sha === registry.candidate_sha &&
      freeze.tree_sha === registry.tree_sha &&
      same(freeze.owner_acceptance_ref, registry.source_acceptance_ref) &&
      git(root, "rev-parse", freeze.tag + "^{commit}")
        .toString()
        .trim() === registry.candidate_sha,
    "FORMAL_SCOPE_SOURCE_FREEZE",
  );
  const pin = controlled(root, freeze.candidate_pin_ref);
  requireGate(
    pin.candidate_sha === registry.candidate_sha &&
      pin.tree_sha === registry.tree_sha &&
      same(pin.path_bindings, ap.accepted_path_bindings),
    "FORMAL_SCOPE_SOURCE_PIN",
  );
  requireGate(
    same(registry.original_records, prep.accepted_records) &&
      same(registry.additional_records, prep.additional_accepted_records),
    "FORMAL_SCOPE_RECORD_OMISSION",
  );
  const required = [...prep.required_items, registry.scope_work_item_id].sort();
  requireGate(
    same(registry.required_items, required),
    "FORMAL_SCOPE_MANDATORY_OMISSION",
  );
  requireGate(
    same(registry.files, prep.files) &&
      same(
        gitHashes(root, registry.candidate_sha, Object.keys(registry.files)),
        registry.files,
      ),
    "FORMAL_SCOPE_SOURCE_BYTES",
  );
  requireGate(
    same(registry.supplemental_witnesses, prep.supplemental_path_witnesses) &&
      same(ap.accepted_supplemental_witnesses, registry.supplemental_witnesses),
    "FORMAL_SCOPE_SUPPLEMENTAL_WITNESS",
  );
  const controlPaths = git(
    root,
    "ls-tree",
    "-r",
    "--name-only",
    registry.candidate_sha,
  )
    .toString()
    .trim()
    .split("\n")
    .filter(
      (p) =>
        /^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p) ||
        p === "package.json",
    );
  requireGate(
    same(Object.keys(registry.controls).sort(), controlPaths.slice().sort()) &&
      same(
        gitHashes(root, registry.candidate_sha, controlPaths),
        registry.controls,
      ),
    "FORMAL_SCOPE_CONTROL_BYTES",
  );
  requireGate(
    registry.custody_root === ".agents/work-items/evidence/ACI-0382/custody" &&
      same(registry.authority_materials, prep.authority_materials),
    "FORMAL_SCOPE_CUSTODY",
  );
  for (const material of registry.authority_materials) {
    requireGate(
      path.basename(material.custody_filename) === material.custody_filename,
      "FORMAL_SCOPE_CUSTODY_ESCAPE",
    );
    readRef(root, {
      uri: "repo://" + registry.custody_root + "/" + material.custody_filename,
      integrity_sha256: material.sha256,
    });
  }
  const historical = registry.historical_reconciliations;
  requireGate(
    historical.length === 1 &&
      historical[0].work_item_id === "ACI-0305" &&
      historical[0].implementation_principal_status === "DISPUTED" &&
      historical[0].owner_corrective_receipt_ref === null,
    "FORMAL_SCOPE_FALSE_RECONCILIATION",
  );
  requireGate(
    same(historical[0].independent_reconciliation_ref, vr.evidence[1]),
    "FORMAL_SCOPE_RECONCILIATION_BINDING",
  );
  readRef(root, historical[0].independent_reconciliation_ref);
  const correction = controlled(root, historical[0].correction_draft_ref);
  requireGate(
    correction.acceptance_granted === false &&
      correction.owner_signed_at === null &&
      correction.owner_signature_ref === null &&
      correction.validation_reconciliation
        .acceptance_implementation_principal !==
        correction.validation_reconciliation
          .validation_implementation_principal,
    "FORMAL_SCOPE_CORRECTION_NOT_SIGNED",
  );
  const result = spawnSync(
    "python",
    [".agents/scripts/scope-evidence-package.py"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    },
  );
  requireGate(
    result.status === 0 &&
      result.stdout.includes("SCOPE_EVIDENCE_PACKAGE=PASS"),
    "FORMAL_SCOPE_ORIGINAL_EVIDENCE",
  );
  return {
    source: registry.candidate_sha,
    business_paths: Object.keys(registry.files).length,
    controls: controlPaths.length,
    required_items: required.length,
    supplemental_paths: registry.supplemental_witnesses.length,
    activation_authorized: false,
    historical_status: "DISPUTED",
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const registry = JSON.parse(fs.readFileSync(registryPath));
    const proof = validateFormalRegistry(process.cwd(), registry);
    if (process.argv.includes("--require-activation"))
      throw new Error(
        "FORMAL_SCOPE_AWAITING_SELF_ACCEPTANCE_AND_HISTORICAL_RECONCILIATION",
      );
    console.log(
      "FORMAL_SCOPE_REGISTRY_CANDIDATE=PASS " + JSON.stringify(proof),
    );
  } catch (error) {
    console.error("FORMAL_SCOPE_REGISTRY_CANDIDATE=FAIL " + error.message);
    process.exitCode = 1;
  }
}
