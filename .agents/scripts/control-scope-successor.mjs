import { canonicalHash } from "./request-fulfillment.mjs";

// An additive control-version chain keeps the already accepted business registry
// intact. Its latest controller must itself contain this selector contract.
export function controlSuccessorScope(root, source, selector, h, p) {
  try {
    return verifyControlScope(root, source, selector, h, p);
  } catch (error) {
    if (
      /^(CONTROL_SCOPE_|SCOPE_|RELEASE_CONTROL_|REFERENCE_BYTES_CHANGED|CONTROLLED_HASH_CHANGED|ACCEPTANCE_BINDING|INDEPENDENT_REVIEW_BINDING|UNSAFE_PATH|PATH_ESCAPE)/.test(
        error.message,
      )
    )
      throw error;
    throw new Error("CONTROL_SCOPE_UNREADABLE", { cause: error });
  }
}
function verifyControlScope(root, source, selector, h, p) {
  h.requireGate(
    selector.control_activation_acceptance_ref !== null,
    "RELEASE_CONTROL_AWAITING_ACCEPTANCE",
  );
  const proof = p.validateSuccessorScope(
    root,
    source,
    selector.registry_ref,
    h,
  );
  const registry = proof.registry;
  function bind(ref, at = source) {
    const ap = p.reference(root, at, ref, h, true);
    p.checkStoredRefs(root, at, "", ap, h);
    for (const vr of ap.accepted_validation_chain || [])
      p.checkStoredRefs(root, at, "", h.readRef(root, vr, true), h);
    h.checkAcceptance(root, ref, ap.accepted_candidate.commit_sha);
    h.requireGate(
      /^ACI-\d{4}$/.test(ap.work_item_id),
      "CONTROL_SCOPE_WORK_ITEM",
    );
    const accepted = ap.accepted_candidate.commit_sha;
    h.requireGate(
      h
        .git(root, "rev-parse", accepted + "^{tree}")
        .toString()
        .trim() === ap.accepted_candidate.tree_sha,
      "CONTROL_SCOPE_TREE",
    );
    h.requireGate(
      h.sha256(
        h.git(
          root,
          "show",
          accepted + ":" + selector.registry_ref.uri.slice(7),
        ),
      ) === selector.registry_ref.integrity_sha256,
      "CONTROL_SCOPE_REGISTRY",
    );
    const frozenPath =
      ".agents/work-items/evidence/" +
      ap.work_item_id +
      "-accepted-freeze.json";
    const bytes = h.git(root, "show", at + ":" + frozenPath);
    h.requireGate(
      h.sha256(bytes) ===
        h.sha256(
          h.readRef(root, {
            uri: "repo://" + frozenPath,
            integrity_sha256: h.sha256(bytes),
          }),
        ),
      "CONTROL_SCOPE_FREEZE",
    );
    const frozen = JSON.parse(bytes);
    h.requireGate(
      canonicalHash(frozen) === frozen.integrity_sha256 &&
        frozen.work_item_id === ap.work_item_id &&
        frozen.candidate_sha === accepted &&
        p.equal(frozen.owner_acceptance_ref, ref) &&
        h
          .git(root, "rev-parse", frozen.tag + "^{commit}")
          .toString()
          .trim() === accepted,
      "CONTROL_SCOPE_FROZEN_TAG",
    );
    return ap;
  }
  const base = bind(selector.activation_acceptance_ref);
  h.requireGate(
    base.work_item_id === registry.scope_work_item_id,
    "CONTROL_SCOPE_BASE_BINDING",
  );
  const latest = bind(selector.control_activation_acceptance_ref);
  h.requireGate(
    latest.work_item_id !== base.work_item_id,
    "CONTROL_SCOPE_OLD_APPROVAL",
  );
  const accepted = latest.accepted_candidate.commit_sha;
  const original = JSON.parse(
    h.git(root, "show", accepted + ":" + p.selectorPath),
  );
  p.keys(original, p.selector2Keys, h);
  h.requireGate(
    original.schema_version === "2.0.0" &&
      p.equal(original.registry_ref, selector.registry_ref) &&
      p.equal(
        original.activation_acceptance_ref,
        selector.activation_acceptance_ref,
      ) &&
      p.equal(
        original.prior_control_acceptance_refs,
        selector.prior_control_acceptance_refs,
      ),
    "CONTROL_SCOPE_NOT_REGISTERED",
  );
  const controls = p.paths(root, accepted, h).filter(p.controls).sort();
  h.requireGate(
    p.equal(controls, p.paths(root, source, h).filter(p.controls).sort()),
    "SCOPE_UNKNOWN_CONTROL_PATH",
  );
  h.requireGate(
    p.equal(
      h.gitHashes(root, accepted, controls),
      h.gitHashes(root, source, controls),
    ),
    "SCOPE_UNACCEPTED_CONTROL_SUCCESSOR",
  );
  h.git(root, "merge-base", "--is-ancestor", accepted, source);
  const ids = new Map([
    [base.work_item_id, base.accepted_candidate.commit_sha],
  ]);
  const seen = new Set();
  function include(ref, at, child) {
    const ap = bind(ref, at),
      sha = ap.accepted_candidate.commit_sha;
    h.git(root, "merge-base", "--is-ancestor", sha, child);
    h.requireGate(
      !ids.has(ap.work_item_id) || ids.get(ap.work_item_id) === sha,
      "CONTROL_SCOPE_VERSION_CONFLICT",
    );
    ids.set(ap.work_item_id, sha);
    if (seen.has(sha)) return;
    seen.add(sha);
    h.requireGate(seen.size <= 64, "CONTROL_SCOPE_CHAIN_LIMIT");
    const old = JSON.parse(h.git(root, "show", sha + ":" + p.selectorPath));
    if (old.schema_version === "1.0.0") {
      h.requireGate(
        p.equal(old.registry_ref, selector.registry_ref) &&
          p.equal(
            old.activation_acceptance_ref,
            selector.activation_acceptance_ref,
          ),
        "CONTROL_SCOPE_PREDECESSOR",
      );
      return;
    }
    p.keys(old, p.selector2Keys, h);
    h.requireGate(
      old.schema_version === "2.0.0" &&
        p.equal(old.registry_ref, selector.registry_ref) &&
        p.equal(
          old.activation_acceptance_ref,
          selector.activation_acceptance_ref,
        ) &&
        Array.isArray(old.prior_control_acceptance_refs),
      "CONTROL_SCOPE_PREDECESSOR",
    );
    for (const prior of old.prior_control_acceptance_refs)
      include(prior, sha, sha);
    if (old.control_activation_acceptance_ref)
      include(old.control_activation_acceptance_ref, sha, sha);
  }
  h.requireGate(
    Array.isArray(selector.prior_control_acceptance_refs) &&
      new Set(
        selector.prior_control_acceptance_refs.map((r) => canonicalHash(r)),
      ).size === selector.prior_control_acceptance_refs.length,
    "CONTROL_SCOPE_DUPLICATE",
  );
  for (const ref of selector.prior_control_acceptance_refs)
    include(ref, accepted, accepted);
  if (original.control_activation_acceptance_ref)
    include(original.control_activation_acceptance_ref, accepted, accepted);
  ids.set(latest.work_item_id, accepted);
  h.git(
    root,
    "merge-base",
    "--is-ancestor",
    base.accepted_candidate.commit_sha,
    accepted,
  );
  const authority = p
    .paths(root, base.accepted_candidate.commit_sha, h)
    .filter((f) => f.startsWith(registry.evidence_root + "/"))
    .sort();
  h.requireGate(
    authority.length > 0 &&
      p.equal(
        authority,
        p
          .paths(root, source, h)
          .filter((f) => f.startsWith(registry.evidence_root + "/"))
          .sort(),
      ) &&
      p.equal(
        h.gitHashes(root, base.accepted_candidate.commit_sha, authority),
        h.gitHashes(root, source, authority),
      ),
    "SCOPE_AUTHORITY_DRIFT",
  );
  return {
    scope_id: registry.scope_id + "::" + latest.work_item_id,
    candidate_sha: registry.candidate_sha,
    acceptance_ref: selector.control_activation_acceptance_ref,
    required_items: [
      ...new Set([...registry.required_items, ...ids.keys()]),
    ].sort(),
    snapshot_sha256: canonicalHash(selector),
  };
}
