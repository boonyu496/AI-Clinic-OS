// ACI0373 was accepted by commit/tree/AP/VR; its original freeze deliberately has no tag.
// This narrow historical format adapter never creates a ref or grants acceptance.
export function checkScopeFreeze(freeze, row, ap, h) {
  if (row.work_item_id === "ACI-0373" && !freeze.tag) {
    h.requireGate(
      freeze.work_item_id === row.work_item_id &&
        freeze.candidate_sha === row.candidate_sha &&
        freeze.candidate_sha === ap.accepted_candidate.commit_sha &&
        freeze.tree_sha === ap.accepted_candidate.tree_sha &&
        freeze.parent_sha === ap.accepted_candidate.parent_sha &&
        freeze.review_base_sha === ap.accepted_candidate.review_base_sha &&
        freeze.acceptance_id === ap.acceptance_id &&
        freeze.review === ap.accepted_candidate.validation_report &&
        freeze.local_tag_created === false &&
        freeze.original_candidate_unchanged === true &&
        freeze.go_live === "WITHHELD",
      "SCOPE_FREEZE_ACCEPTANCE",
    );
    return;
  }
  h.requireGate(
    freeze.work_item_id === row.work_item_id &&
      freeze.candidate_sha === row.candidate_sha &&
      freeze.tag &&
      h.tagCommit(freeze.tag) === row.candidate_sha,
    "SCOPE_FROZEN_TAG",
  );
  h.requireGate(
    h.equal(freeze.owner_acceptance_ref, row.acceptance_ref),
    "SCOPE_FREEZE_ACCEPTANCE",
  );
}

export function scopePinEntries(pin, freeze, row, h) {
  const tagless0373 = row.work_item_id === "ACI-0373" && !freeze.tag;
  h.requireGate(
    pin.candidate_sha === row.candidate_sha &&
      (tagless0373
        ? pin.tree_sha === freeze.tree_sha &&
          pin.parent_sha === freeze.parent_sha &&
          pin.review_base_sha === freeze.review_base_sha
        : h.equal(freeze.candidate_pin_ref, row.pin_ref)),
    "SCOPE_PIN_BINDING",
  );
  const entries = tagless0373 ? pin.path_bindings : pin.paths || pin.files;
  h.requireGate(entries && typeof entries === "object", "SCOPE_PIN_REQUIRED");
  return Array.isArray(entries)
    ? entries
    : Object.entries(entries).map(([file, value]) => ({
        ...value,
        path: file,
      }));
}
