import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { checkScopeFreeze, scopePinEntries } from "./scope-freeze-binding.mjs";

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const freeze = read("../work-items/evidence/ACI-0373-accepted-freeze.json");
const ap = read("../work-items/approvals/ACI-0373-owner-final-acceptance.json");
const pin = read("../work-items/evidence/ACI-0373-candidate.json");
const row = { work_item_id: "ACI-0373", candidate_sha: freeze.candidate_sha };
const h = {
  requireGate: (ok, code) => {
    if (!ok) throw new Error(code);
  },
  equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  tagCommit: () => {
    throw Error("Unexpected tag lookup");
  },
};

test("real immutable AP037301 freeze and pin need no manufactured tag", () => {
  checkScopeFreeze(freeze, row, ap, h);
  assert.equal(scopePinEntries(pin, freeze, row, h).length, 99);
});

test("tagless freeze rejects candidate, tree, parent, review, owner-id or safety drift", () => {
  for (const [key, value] of Object.entries({
    candidate_sha: "0".repeat(40),
    tree_sha: "0".repeat(40),
    parent_sha: "0".repeat(40),
    review_base_sha: "0".repeat(40),
    acceptance_id: "AP-FAKE",
    review: "VR-FAKE",
    local_tag_created: true,
    original_candidate_unchanged: false,
    go_live: "GRANTED",
  })) {
    assert.throws(
      () => checkScopeFreeze({ ...freeze, [key]: value }, row, ap, h),
      /SCOPE_FREEZE_ACCEPTANCE/,
    );
  }
});

test("tagless exception cannot be used by another WorkItem or altered pin", () => {
  assert.throws(
    () =>
      checkScopeFreeze(
        { ...freeze, work_item_id: "ACI-0379" },
        { ...row, work_item_id: "ACI-0379" },
        ap,
        h,
      ),
    /SCOPE_FROZEN_TAG/,
  );
  for (const key of [
    "candidate_sha",
    "tree_sha",
    "parent_sha",
    "review_base_sha",
  ]) {
    assert.throws(
      () => scopePinEntries({ ...pin, [key]: "0".repeat(40) }, freeze, row, h),
      /SCOPE_PIN_BINDING/,
    );
  }
});

test("legacy refs still require original tag and owner/pin binding", () => {
  const legacyRow = {
    work_item_id: "ACI-0353",
    candidate_sha: "a".repeat(40),
    acceptance_ref: { uri: "repo://ap", integrity_sha256: "b".repeat(64) },
    pin_ref: { uri: "repo://pin", integrity_sha256: "c".repeat(64) },
  };
  const legacy = {
    work_item_id: legacyRow.work_item_id,
    candidate_sha: legacyRow.candidate_sha,
    tag: "original",
    owner_acceptance_ref: legacyRow.acceptance_ref,
    candidate_pin_ref: legacyRow.pin_ref,
  };
  const helpers = { ...h, tagCommit: () => legacyRow.candidate_sha };
  checkScopeFreeze(legacy, legacyRow, {}, helpers);
  assert.throws(
    () =>
      checkScopeFreeze(
        legacy,
        legacyRow,
        {},
        { ...helpers, tagCommit: () => "0".repeat(40) },
      ),
    /SCOPE_FROZEN_TAG/,
  );
  assert.throws(
    () =>
      checkScopeFreeze(
        { ...legacy, owner_acceptance_ref: null },
        legacyRow,
        {},
        helpers,
      ),
    /SCOPE_FREEZE_ACCEPTANCE/,
  );
  assert.throws(
    () =>
      scopePinEntries(
        { candidate_sha: legacyRow.candidate_sha, files: {} },
        { ...legacy, candidate_pin_ref: null },
        legacyRow,
        helpers,
      ),
    /SCOPE_PIN_BINDING/,
  );
});
