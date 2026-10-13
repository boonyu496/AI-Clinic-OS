import { canonicalHash } from "./request-fulfillment.mjs";
import {
  git,
  gitHashes,
  readRef,
  sha256,
  requireGate,
} from "./release-gate.mjs";
import { validateFormalRegistry } from "./formal-scope-registry.mjs";
import { validateHistoricalCorrection } from "./historical-acceptance-correction.mjs";

export const formalSelectorKeys = [
  "schema_version",
  "scope_work_item_id",
  "registry_ref",
  "registry_acceptance_ref",
  "prior_control_acceptance_refs",
  "historical_correction_ref",
  "activation_acceptance_ref",
];
export const withheldResult =
  "Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy";
const selectorPath = ".agents/work-items/evidence/accepted-scope-active.json";
const equal = (a, b) =>
  canonicalHash({ value: a }) === canonicalHash({ value: b });
const business = (p) =>
  /^(apps|packages|services)\//.test(p) || p === "pnpm-lock.yaml";
const control = (p) =>
  /^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p) ||
  p === "package.json";
const authorities = {
  "ACI-0383": [
    "FORMAL_SCOPE_REGISTRY_CONSTRUCTION_ONLY",
    "b45f2af6997f3701ec5ce9ce6314f844ec82dd1c",
    "bd06acee6d8bd56b41902739e4e6354289c00f28924619cc3ec6c0967bb8e41e",
  ],
  "ACI-0384": [
    "FORMAL_RELEASE_ENTRY_PRECONDITION_ONLY",
    "8653d0e3bb028aa212f83115f0bdc0c6eb81b737",
    "d52d9955edd2d49cda50190dc3c8a63986503c741ba59cd59cfc34b934b8704c",
  ],
  "ACI-0385": [
    "FORMAL_RELEASE_ENTRY_OWN_ACCEPTANCE_REPAIR_ONLY",
    "2287ff85410cda5a4f36f075658904f6f38e92dd",
    "1aaaec6a1798d16f8a162e4e62cfff3beac3e027df5007f775daac67c5ba5916",
  ],
  "ACI-0386": [
    "V1_REUSE_AND_WORK_ITEM_CLOSURE_OBSERVATION_ONLY",
    "b5131cd386eca0730c872c4f009caa9b84bc92d9",
    "d7a384cc379e2456c3a8bd032cb74fcfa612d0fac73becc19e9878f605693d30",
  ],
  "ACI-0387": [
    "HISTORICAL_CORRECTION_ENTRY_WIRING_ONLY",
    "806f077a9d028ab6f7a8802a01e47184a361341c",
    "60ffecf6606e94bf255310c987a12bb92526d2c0c25a1669990a69db6105cdc7",
  ],
};
function paths(root, source) {
  return git(root, "ls-tree", "-r", "--name-only", "-z", source)
    .toString()
    .split("\0")
    .filter(Boolean);
}
function trackedRef(root, source, ref, controlled = false) {
  let bytes;
  try {
    bytes = readRef(root, ref);
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("FORMAL_COMPAT_REFERENCE_MISSING", { cause: error });
    throw error;
  }
  requireGate(
    sha256(git(root, "show", source + ":" + ref.uri.slice(7))) ===
      sha256(bytes),
    "FORMAL_COMPAT_UNCOMMITTED_REFERENCE",
  );
  if (!controlled) return bytes;
  const value = JSON.parse(bytes);
  requireGate(
    canonicalHash(value) === value.integrity_sha256,
    "FORMAL_COMPAT_AUTHORITY_HASH",
  );
  return value;
}
function bindAuthority(root, source, ref, id) {
  requireGate(
    ref?.uri ===
      "repo://.agents/work-items/approvals/" +
        id +
        "-owner-final-acceptance.json",
    "FORMAL_COMPAT_AUTHORITY_PATH",
  );
  const ap = trackedRef(root, source, ref, true),
    [scope, sha, reviewHash] = authorities[id];
  requireGate(
    ap.work_item_id === id &&
      ap.acceptance_scope === scope &&
      ap.acceptance_granted === true &&
      ap.acceptance_principal === "project_owner@ai-clinic-os" &&
      ap.implementation_principal === "codex@host" &&
      ap.validation_principal === "cursor@host" &&
      ap.accepted_candidate.commit_sha === sha &&
      ap.activation_authorized === false &&
      ap.clinical_activation_authorized === false &&
      ap.merge_authorized === false &&
      ap.deployment_authorized === false &&
      ap.go_live === "WITHHELD",
    "FORMAL_COMPAT_AUTHORITY_SCOPE",
  );
  const vr = trackedRef(root, source, ap.accepted_validation_chain[0], true);
  requireGate(
    canonicalHash(vr) === reviewHash &&
      vr.conclusion === "PASS" &&
      vr.commit_or_tree_ref === sha &&
      vr.report_id === ap.accepted_candidate.validation_report &&
      vr.implementation_principal === ap.implementation_principal &&
      vr.validation_principal === ap.validation_principal,
    "FORMAL_COMPAT_INDEPENDENT_REVIEW",
  );
  requireGate(
    equal(
      vr.results.filter((r) => r.status !== "PASS"),
      ap.scoped_out_results,
    ),
    "FORMAL_COMPAT_RETAINED_FAILURES",
  );
  for (const r of [
    ap.authorization_source_ref,
    ...ap.accepted_raw_evidence_refs,
    ...vr.evidence,
  ])
    trackedRef(root, source, r);
  requireGate(
    git(root, "rev-parse", sha + "^{tree}")
      .toString()
      .trim() === ap.accepted_candidate.tree_sha,
    "FORMAL_COMPAT_ACCEPTED_TREE",
  );
  const freezeName =
    ".agents/work-items/evidence/" + id + "-accepted-freeze.json";
  const freezeBytes = git(root, "show", source + ":" + freezeName);
  const freeze = trackedRef(
    root,
    source,
    { uri: "repo://" + freezeName, integrity_sha256: sha256(freezeBytes) },
    true,
  );
  requireGate(
    freeze.candidate_sha === sha &&
      freeze.work_item_id === id &&
      equal(freeze.owner_acceptance_ref, ref) &&
      git(root, "rev-parse", freeze.tag + "^{commit}")
        .toString()
        .trim() === sha,
    "FORMAL_COMPAT_FREEZE",
  );
  const pin = trackedRef(root, source, freeze.candidate_pin_ref, true);
  requireGate(
    pin.candidate_sha === sha &&
      pin.tree_sha === ap.accepted_candidate.tree_sha &&
      equal(pin.path_bindings, ap.accepted_path_bindings),
    "FORMAL_COMPAT_PIN",
  );
  const expected = Object.fromEntries(
    ap.accepted_path_bindings.map((x) => [x.path, x.raw_sha256]),
  );
  requireGate(
    equal(gitHashes(root, sha, Object.keys(expected)), expected),
    "FORMAL_COMPAT_ACCEPTED_PIN_BYTES",
  );
  return ap;
}
export function validateFormalSelectorCandidate(root, source, selector) {
  requireGate(
    /^[a-f0-9]{40}$/.test(source) &&
      equal(Object.keys(selector).sort(), formalSelectorKeys.slice().sort()) &&
      selector.schema_version === "3.0.0" &&
      selector.scope_work_item_id === "ACI-0388" &&
      Array.isArray(selector.prior_control_acceptance_refs) &&
      selector.prior_control_acceptance_refs.length === 4,
    "FORMAL_COMPAT_SELECTOR_SHAPE",
  );
  const base = bindAuthority(
    root,
    source,
    selector.registry_acceptance_ref,
    "ACI-0383",
  );
  requireGate(
    selector.registry_ref?.uri ===
      "repo://.agents/work-items/evidence/ACI-0383/formal-registry.json" &&
      sha256(
        git(
          root,
          "show",
          base.accepted_candidate.commit_sha +
            ":" +
            selector.registry_ref.uri.slice(7),
        ),
      ) === selector.registry_ref.integrity_sha256,
    "FORMAL_COMPAT_ACCEPTED_REGISTRY",
  );
  const registry = trackedRef(root, source, selector.registry_ref, true);
  const registryProof = validateFormalRegistry(root, registry);
  const currentBusiness = paths(root, source).filter(business).sort();
  requireGate(
    equal(currentBusiness, Object.keys(registry.files).sort()),
    "FORMAL_COMPAT_UNKNOWN_BUSINESS_PATH",
  );
  requireGate(
    equal(gitHashes(root, source, currentBusiness), registry.files),
    "FORMAL_COMPAT_UNACCEPTED_BUSINESS_BYTES",
  );
  let previous = base.accepted_candidate.commit_sha;
  const chain = [base];
  for (let i = 0; i < 4; i++) {
    const id = "ACI-038" + (i + 4),
      ap = bindAuthority(
        root,
        source,
        selector.prior_control_acceptance_refs[i],
        id,
      );
    const accepted = ap.accepted_candidate.commit_sha;
    git(root, "merge-base", "--is-ancestor", previous, accepted);
    const changed = git(
      root,
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      previous,
      accepted,
    )
      .toString()
      .split("\0")
      .filter(control);
    const pin = new Map(
      ap.accepted_path_bindings.map((x) => [x.path, x.raw_sha256]),
    );
    const hashes = changed.length ? gitHashes(root, accepted, changed) : {};
    for (const p of changed)
      requireGate(
        pin.get(p) === hashes[p],
        "FORMAL_COMPAT_UNREGISTERED_CONTROL_INCREMENT:" + id + ":" + p,
      );
    chain.push(ap);
    previous = accepted;
  }
  const correction = trackedRef(
    root,
    source,
    selector.historical_correction_ref,
    true,
  );
  requireGate(
    equal(
      selector.historical_correction_ref,
      chain.at(-1).historical_correction_ref,
    ),
    "FORMAL_COMPAT_CORRECTION_BINDING",
  );
  for (const [key, ref] of Object.entries(correction))
    if (key.endsWith("_ref") && ref) trackedRef(root, source, ref);
  const correctionProof = validateHistoricalCorrection(root, correction);
  // Only declared controller work may differ from the last independently accepted
  // entry. This proves candidate authorization, never acceptance of new bytes.
  git(root, "merge-base", "--is-ancestor", previous, source);
  const workName = ".agents/work-items/ACI-0388.json",
    workBytes = git(root, "show", source + ":" + workName);
  const work = JSON.parse(workBytes);
  requireGate(
    canonicalHash(work) === work.integrity_sha256,
    "FORMAL_COMPAT_CONTROLLER_WORK_HASH",
  );
  requireGate(
    work.work_item_id === "ACI-0388" &&
      work.implementation_principal === "codex@host" &&
      work.validation_principal === "cursor@host" &&
      work.approval_principal === "project_owner@ai-clinic-os" &&
      work.allowed_paths?.length > 0,
    "FORMAL_COMPAT_CONTROLLER_WORK_ITEM",
  );
  const oldControls = paths(root, previous).filter(control).sort(),
    currentControls = paths(root, source).filter(control).sort();
  requireGate(
    oldControls.every((p) => currentControls.includes(p)),
    "FORMAL_COMPAT_CONTROL_DELETION",
  );
  const delta = git(
    root,
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    previous,
    source,
  )
    .toString()
    .split("\0")
    .filter(control);
  for (const p of delta)
    requireGate(
      work.allowed_paths.includes(p),
      "FORMAL_COMPAT_UNAUTHORIZED_CONTROL_PATH:" + p,
    );
  const required = [
    ...new Set([
      ...registry.required_items,
      ...chain.map((a) => a.work_item_id),
      "ACI-0388",
    ]),
  ].sort();
  return {
    registry,
    registryProof,
    correction: correctionProof,
    control_chain: chain.map((a) => ({
      work_item_id: a.work_item_id,
      candidate_sha: a.accepted_candidate.commit_sha,
    })),
    pending_control_paths: delta,
    control_paths: currentControls,
    required_items: required,
    activation_pending: selector.activation_acceptance_ref === null,
    release_authorized: false,
  };
}
export function assertFormalActivationDeclaration(ap, vr) {
  requireGate(
    ap.work_item_id === "ACI-0388" &&
      ap.acceptance_type === "OWNER_FINAL_ACCEPTANCE" &&
      ap.acceptance_granted === true &&
      ap.acceptance_principal === "project_owner@ai-clinic-os" &&
      ap.acceptance_scope === "FORMAL_SCOPE_AND_CONTROL_COMPATIBILITY_ONLY" &&
      ap.local_scope_activation_authorized === true &&
      ap.clinical_activation_authorized === false &&
      ap.deployment_authorized === false &&
      ap.merge_authorized === false &&
      ap.go_live === "WITHHELD" &&
      ap.implementation_principal === "codex@host" &&
      ap.validation_principal === "cursor@host" &&
      vr.work_item_id === ap.work_item_id &&
      vr.report_id === ap.accepted_candidate.validation_report &&
      vr.commit_or_tree_ref === ap.accepted_candidate.commit_sha &&
      vr.implementation_principal === ap.implementation_principal &&
      vr.validation_principal === ap.validation_principal &&
      vr.conclusion === "PASS" &&
      vr.results?.length > 0,
    "FORMAL_COMPAT_ACTIVATION_DECLARATION",
  );
  const failures = vr.results.filter((r) => r.status !== "PASS");
  requireGate(
    failures.length <= 1 &&
      failures.every(
        (r) => r.status === "FAIL" && r.command === withheldResult,
      ) &&
      equal(failures, ap.scoped_out_results || []),
    "FORMAL_COMPAT_ACTIVATION_REVIEW_FAILURE",
  );
}
export function activeFormalSelectorScope(root, source, selector) {
  const proof = validateFormalSelectorCandidate(root, source, selector);
  requireGate(
    selector.activation_acceptance_ref !== null,
    "FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE",
  );
  requireGate(
    selector.activation_acceptance_ref?.uri ===
      "repo://.agents/work-items/approvals/ACI-0388-owner-final-acceptance.json",
    "FORMAL_COMPAT_ACTIVATION_PATH",
  );
  const ap = trackedRef(root, source, selector.activation_acceptance_ref, true);
  const vr = trackedRef(root, source, ap.accepted_validation_chain[0], true);
  assertFormalActivationDeclaration(ap, vr);
  for (const ref of [
    ap.authorization_source_ref,
    ...ap.accepted_raw_evidence_refs,
    ...vr.evidence,
  ])
    trackedRef(root, source, ref);
  const accepted = ap.accepted_candidate.commit_sha;
  requireGate(
    /^[a-f0-9]{40}$/.test(accepted) &&
      git(root, "rev-parse", accepted + "^{tree}")
        .toString()
        .trim() === ap.accepted_candidate.tree_sha,
    "FORMAL_COMPAT_ACTIVATION_TREE",
  );
  git(root, "merge-base", "--is-ancestor", accepted, source);
  const original = JSON.parse(git(root, "show", accepted + ":" + selectorPath));
  requireGate(
    original.activation_acceptance_ref === null &&
      equal({ ...selector, activation_acceptance_ref: null }, original),
    "FORMAL_COMPAT_SELECTOR_NOT_IN_ACCEPTED_SOURCE",
  );
  const controls = paths(root, accepted).filter(control).sort();
  requireGate(
    equal(controls, proof.control_paths) &&
      equal(
        gitHashes(root, accepted, controls),
        gitHashes(root, source, controls),
      ),
    "FORMAL_COMPAT_UNACCEPTED_CONTROLLER_SUCCESSOR",
  );
  const authority = paths(root, accepted)
    .filter((p) =>
      p.startsWith(".agents/work-items/evidence/ACI-0382/custody/"),
    )
    .sort();
  requireGate(
    authority.length === 184 &&
      equal(
        gitHashes(root, accepted, authority),
        gitHashes(root, source, authority),
      ),
    "FORMAL_COMPAT_CUSTODY_DRIFT",
  );
  const freezeName =
      ".agents/work-items/evidence/ACI-0388-accepted-freeze.json",
    bytes = git(root, "show", source + ":" + freezeName);
  const freeze = trackedRef(
    root,
    source,
    { uri: "repo://" + freezeName, integrity_sha256: sha256(bytes) },
    true,
  );
  requireGate(
    freeze.candidate_sha === accepted &&
      freeze.work_item_id === "ACI-0388" &&
      equal(freeze.owner_acceptance_ref, selector.activation_acceptance_ref) &&
      git(root, "rev-parse", freeze.tag + "^{commit}")
        .toString()
        .trim() === accepted,
    "FORMAL_COMPAT_ACTIVATION_FREEZE",
  );
  return {
    scope_id: proof.registry.scope_id + "::ACI-0388",
    candidate_sha: proof.registry.candidate_sha,
    acceptance_ref: selector.activation_acceptance_ref,
    required_items: proof.required_items,
    snapshot_sha256: canonicalHash(selector),
    release_authorized: false,
  };
}
