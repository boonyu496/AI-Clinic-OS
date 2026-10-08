import fs from "node:fs";
import path from "node:path";
import { canonicalHash } from "./request-fulfillment.mjs";
import { controlSuccessorScope } from "./control-scope-successor.mjs";

export const selectorPath =
  ".agents/work-items/evidence/accepted-scope-active.json";
const business = (p) =>
  /^(apps|packages|services)\//.test(p) || p === "pnpm-lock.yaml";
const controls = (p) =>
  /^(\.agents\/(scripts|schemas)|infra|\.github)\//.test(p) ||
  p === "package.json";
const equal = (a, b) =>
  canonicalHash({ value: a }) === canonicalHash({ value: b });
const unique = (values) => values.length === new Set(values).size;
const selector2Keys = [
  "schema_version",
  "registry_ref",
  "activation_acceptance_ref",
  "prior_control_acceptance_refs",
  "control_activation_acceptance_ref",
];

// Release evidence comes from the committed candidate, never an ignored/local AP.
function tracked(root, source, relative, h) {
  h.safeRelative(relative);
  const bytes = h.git(root, "show", source + ":" + relative);
  h.requireGate(
    h.sha256(fs.readFileSync(h.inside(root, relative))) === h.sha256(bytes),
    "SCOPE_UNCOMMITTED_EVIDENCE",
  );
  return bytes;
}
function keys(value, expected, h) {
  h.requireGate(
    value &&
      !Array.isArray(value) &&
      typeof value === "object" &&
      equal(Object.keys(value).sort(), expected.slice().sort()),
    "SCOPE_SHAPE",
  );
}
function reference(root, source, ref, h, controlled = false) {
  keys(ref, ["uri", "integrity_sha256"], h);
  h.requireGate(
    /^repo:\/\//.test(ref.uri) && /^[a-f0-9]{64}$/.test(ref.integrity_sha256),
    "SCOPE_REFERENCE",
  );
  const bytes = tracked(root, source, ref.uri.slice(7), h);
  h.requireGate(
    h.sha256(bytes) === ref.integrity_sha256,
    "SCOPE_REFERENCE_CHANGED",
  );
  const value = JSON.parse(bytes);
  if (controlled)
    h.requireGate(
      canonicalHash(value) === value.integrity_sha256,
      "SCOPE_CONTROLLED_HASH",
    );
  return value;
}
function paths(root, source, h) {
  return h
    .git(root, "ls-tree", "-r", "--name-only", source)
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean);
}
function checkStoredRefs(root, source, custody, value, h) {
  if (!value || typeof value !== "object") return;
  if ("uri" in value && "integrity_sha256" in value) {
    h.requireGate(
      /^repo:\/\//.test(value.uri) &&
        /^[a-f0-9]{64}$/.test(value.integrity_sha256),
      "SCOPE_REFERENCE",
    );
    const relative = h.safeRelative(
      (custody ? custody + "/" : "") + h.safeRelative(value.uri.slice(7)),
    );
    h.requireGate(
      h.sha256(tracked(root, source, relative, h)) === value.integrity_sha256,
      "SCOPE_CUSTODY_CHANGED",
    );
  } else
    for (const child of Object.values(value))
      checkStoredRefs(root, source, custody, child, h);
}
function acceptance(root, source, custody, ref, candidate, h) {
  h.safeRelative(custody);
  checkStoredRefs(root, source, custody, ref, h);
  const folder = h.inside(root, custody);
  const ap = h.checkAcceptance(folder, ref, candidate);
  checkStoredRefs(root, source, custody, ap, h);
  for (const vrRef of ap.accepted_validation_chain) {
    const vr = h.readRef(folder, vrRef, true);
    checkStoredRefs(root, source, custody, vr, h);
  }
  h.requireGate(
    h.git(root, "show", "-s", "--format=%T", candidate).toString().trim() ===
      ap.accepted_candidate.tree_sha,
    "SCOPE_ACCEPTED_TREE",
  );
  return ap;
}

export function scopeSelector(root, source, h) {
  const found = h
    .git(root, "ls-tree", "--name-only", source, "--", selectorPath)
    .toString()
    .trim();
  if (!found) {
    h.requireGate(
      !fs.existsSync(path.join(root, selectorPath)),
      "SCOPE_UNCOMMITTED_SELECTOR",
    );
    return null;
  }
  const selector = JSON.parse(tracked(root, source, selectorPath, h));
  if (selector.schema_version === "2.0.0") {
    keys(selector, selector2Keys, h);
    return selector;
  }
  keys(
    selector,
    ["schema_version", "registry_ref", "activation_acceptance_ref"],
    h,
  );
  h.requireGate(selector.schema_version === "1.0.0", "SCOPE_SELECTOR_VERSION");
  return selector;
}

// This is a source-only preflight. It cannot authorize a build or activation.
export function validateSuccessorScope(root, source, registryRef, h) {
  const registry = reference(root, source, registryRef, h, true);
  keys(
    registry,
    [
      "schema_version",
      "scope_id",
      "candidate_sha",
      "tree_sha",
      "source_acceptance_ref",
      "evidence_root",
      "predecessor_ref",
      "inventory_ref",
      "records",
      "required_items",
      "files",
      "scope_work_item_id",
      "integrity_sha256",
    ],
    h,
  );
  h.requireGate(
    registry.schema_version === "2.0.0" &&
      /^[a-f0-9]{40}$/.test(registry.candidate_sha) &&
      /^[a-f0-9]{40}$/.test(registry.tree_sha) &&
      /^ACI-\d{4}$/.test(registry.scope_work_item_id) &&
      typeof registry.scope_id === "string" &&
      registry.scope_id.length > 0,
    "SCOPE_VERSION_BINDING",
  );
  const old = reference(root, source, registry.predecessor_ref, h);
  h.requireGate(
    old.files && old.required_items?.length >= 9 && unique(old.required_items),
    "SCOPE_PREDECESSOR",
  );
  const sourceAp = acceptance(
    root,
    source,
    registry.evidence_root,
    registry.source_acceptance_ref,
    registry.candidate_sha,
    h,
  );
  h.requireGate(
    sourceAp.accepted_candidate.tree_sha === registry.tree_sha,
    "SCOPE_SOURCE_TREE",
  );
  const inventory = reference(root, source, registry.inventory_ref, h);
  const inventoryPath = registry.inventory_ref.uri.slice(7);
  h.requireGate(
    h.sha256(
      h.git(root, "show", registry.candidate_sha + ":" + inventoryPath),
    ) === registry.inventory_ref.integrity_sha256,
    "SCOPE_INVENTORY_NOT_ACCEPTED",
  );
  h.requireGate(
    Array.isArray(inventory.accepted_successors) &&
      inventory.accepted_successors.length > 0,
    "SCOPE_INVENTORY",
  );
  const requiredRecords = [
    ...new Set([
      ...inventory.accepted_successors.map((r) => r.work_item_id),
      sourceAp.work_item_id,
    ]),
  ].sort();
  h.requireGate(
    Array.isArray(registry.records) &&
      unique(registry.records.map((r) => r.work_item_id)) &&
      equal(
        registry.records.map((r) => r.work_item_id).sort(),
        requiredRecords,
      ),
    "SCOPE_ACCEPTED_ITEM_OMISSION",
  );
  const witnesses = new Map();
  const ids = [];
  for (const row of registry.records) {
    keys(
      row,
      [
        "work_item_id",
        "candidate_sha",
        "acceptance_ref",
        "freeze_ref",
        "pin_ref",
        "work_item_ref",
        "supporting_work_items",
      ],
      h,
    );
    h.requireGate(
      /^ACI-\d{4}$/.test(row.work_item_id) &&
        /^[a-f0-9]{40}$/.test(row.candidate_sha),
      "SCOPE_RECORD_ID",
    );
    const ap = acceptance(
      root,
      source,
      registry.evidence_root,
      row.acceptance_ref,
      row.candidate_sha,
      h,
    );
    h.requireGate(ap.work_item_id === row.work_item_id, "SCOPE_RECORD_BINDING");
    const expectedRecord = inventory.accepted_successors.find(
      (r) => r.work_item_id === row.work_item_id,
    );
    h.requireGate(
      row.candidate_sha ===
        (expectedRecord?.candidate_sha || registry.candidate_sha),
      "SCOPE_INVENTORY_VERSION",
    );
    const custodyRoot = h.inside(root, registry.evidence_root);
    for (const ref of [row.freeze_ref, row.pin_ref, row.work_item_ref].filter(
      Boolean,
    ))
      checkStoredRefs(root, source, registry.evidence_root, ref, h);
    const freeze = JSON.parse(h.readRef(custodyRoot, row.freeze_ref));
    h.requireGate(
      freeze.work_item_id === row.work_item_id &&
        freeze.candidate_sha === row.candidate_sha &&
        freeze.tag &&
        h
          .git(root, "rev-parse", freeze.tag + "^{commit}")
          .toString()
          .trim() === row.candidate_sha,
      "SCOPE_FROZEN_TAG",
    );
    h.requireGate(
      equal(freeze.owner_acceptance_ref, row.acceptance_ref),
      "SCOPE_FREEZE_ACCEPTANCE",
    );
    const work = JSON.parse(h.readRef(custodyRoot, row.work_item_ref));
    h.requireGate(
      work.work_item_id === row.work_item_id &&
        work.implementation_principal === ap.implementation_principal &&
        work.allowed_paths?.length > 0,
      "SCOPE_WORK_ITEM",
    );
    h.requireGate(
      h.sha256(
        h.git(
          root,
          "show",
          row.candidate_sha +
            ":.agents/work-items/" +
            row.work_item_id +
            ".json",
        ),
      ) === row.work_item_ref.integrity_sha256,
      "SCOPE_WORK_ITEM_NOT_REVIEWED",
    );
    h.requireGate(Array.isArray(row.supporting_work_items), "SCOPE_WORK_ITEM");
    const supporting = row.supporting_work_items.map((entry) => {
      keys(entry, ["work_item_id", "work_item_ref"], h);
      h.requireGate(/^ACI-\d{4}$/.test(entry.work_item_id), "SCOPE_WORK_ITEM");
      checkStoredRefs(
        root,
        source,
        registry.evidence_root,
        entry.work_item_ref,
        h,
      );
      const original = JSON.parse(h.readRef(custodyRoot, entry.work_item_ref));
      h.requireGate(
        original.work_item_id === entry.work_item_id &&
          original.implementation_principal === ap.implementation_principal &&
          original.allowed_paths?.length > 0 &&
          original.human_gate_record,
        "SCOPE_SUPPORTING_WORK_ITEM",
      );
      h.requireGate(
        h.sha256(
          h.git(
            root,
            "show",
            row.candidate_sha +
              ":.agents/work-items/" +
              entry.work_item_id +
              ".json",
          ),
        ) === entry.work_item_ref.integrity_sha256,
        "SCOPE_WORK_ITEM_NOT_REVIEWED",
      );
      checkStoredRefs(
        root,
        source,
        registry.evidence_root,
        original.human_gate_record,
        h,
      );
      h.requireGate(
        h.sha256(
          h.git(
            root,
            "show",
            row.candidate_sha + ":" + original.human_gate_record.uri.slice(7),
          ),
        ) === original.human_gate_record.integrity_sha256,
        "SCOPE_SUPPORTING_AUTHORIZATION",
      );
      return original;
    });
    h.requireGate(
      unique(row.supporting_work_items.map((s) => s.work_item_id)),
      "SCOPE_WORK_ITEM",
    );
    const matches = (file) =>
      [work, ...supporting].some((w) =>
        w.allowed_paths.some(
          (allowed) =>
            allowed === file ||
            (allowed.endsWith("*") &&
              !allowed.slice(0, -1).includes("*") &&
              file.startsWith(allowed.slice(0, -1))),
        ),
      );
    ids.push(row.work_item_id);
    if (row.work_item_id === "ACI-0315")
      h.requireGate(
        old.candidate_sha === row.candidate_sha,
        "SCOPE_BASELINE_BINDING",
      );
    if (row.work_item_id === "ACI-0316")
      h.requireGate(
        h.sha256(
          h.git(
            root,
            "show",
            row.candidate_sha + ":" + registry.predecessor_ref.uri.slice(7),
          ),
        ) === registry.predecessor_ref.integrity_sha256,
        "SCOPE_PREDECESSOR_CHANGED",
      );
    if (!row.pin_ref) {
      h.requireGate(row.work_item_id === "ACI-0314", "SCOPE_PIN_REQUIRED");
      continue;
    }
    const pin = JSON.parse(h.readRef(custodyRoot, row.pin_ref));
    if (pin.integrity_sha256)
      h.requireGate(
        canonicalHash(pin) === pin.integrity_sha256,
        "SCOPE_PIN_HASH",
      );
    h.requireGate(
      pin.candidate_sha === row.candidate_sha &&
        equal(freeze.candidate_pin_ref, row.pin_ref),
      "SCOPE_PIN_BINDING",
    );
    const entries = pin.paths || pin.files;
    h.requireGate(entries && typeof entries === "object", "SCOPE_PIN_REQUIRED");
    const list = Array.isArray(entries)
      ? entries
      : Object.entries(entries).map(([file, value]) => ({
          ...value,
          path: file,
        }));
    h.requireGate(unique(list.map((p) => p.path)), "SCOPE_DUPLICATE_PIN_PATH");
    const checkedPaths = list.filter((p) => business(p.path));
    const hashes = checkedPaths.length
      ? h.gitHashes(
          root,
          row.candidate_sha,
          checkedPaths.map((p) => h.safeRelative(p.path)),
        )
      : {};
    for (const entry of checkedPaths) {
      const hash = entry.git_blob_sha256 || entry.raw_sha256;
      h.requireGate(
        /^[a-f0-9]{64}$/.test(hash) && hashes[entry.path] === hash,
        "SCOPE_PIN_BYTES",
      );
      // A cumulative pin can carry an earlier accepted path. That path inherits
      // its original authorization only when the exact original bytes agree.
      h.requireGate(
        matches(entry.path) || witnesses.get(entry.path)?.has(hash),
        "SCOPE_UNAUTHORIZED_PATH:" + row.work_item_id + ":" + entry.path,
      );
      if (!witnesses.has(entry.path)) witnesses.set(entry.path, new Set());
      witnesses.get(entry.path).add(hash);
    }
  }
  h.requireGate(
    ids.includes("ACI-0314") && ids.includes("ACI-0315"),
    "SCOPE_BASELINE_LINK",
  );
  const required = [
    ...old.required_items,
    ...ids.filter((id) => !["ACI-0314", "ACI-0315"].includes(id)),
    registry.scope_work_item_id,
  ].sort();
  h.requireGate(
    Array.isArray(registry.required_items) &&
      unique(registry.required_items) &&
      equal(registry.required_items.slice().sort(), required),
    "SCOPE_REQUIRED_ITEM_OMISSION",
  );
  const expected = paths(root, registry.candidate_sha, h)
    .filter(business)
    .sort();
  h.requireGate(
    registry.files &&
      !Array.isArray(registry.files) &&
      equal(Object.keys(registry.files).sort(), expected),
    "SCOPE_FILE_OMISSION",
  );
  const baselinePaths = Object.keys(old.files);
  h.requireGate(
    equal(h.gitHashes(root, old.candidate_sha, baselinePaths), old.files),
    "SCOPE_BASELINE_CHANGED",
  );
  h.requireGate(
    baselinePaths.every((p) => p in registry.files),
    "SCOPE_BASELINE_DELETION",
  );
  h.requireGate(
    equal(h.gitHashes(root, registry.candidate_sha, expected), registry.files),
    "SCOPE_REGISTRY_BYTES",
  );
  for (const file of expected) {
    if (old.files[file] !== registry.files[file])
      h.requireGate(
        witnesses.get(file)?.has(registry.files[file]),
        "SCOPE_UNACCEPTED_SUCCESSOR:" + file,
      );
  }
  h.requireGate(
    equal(paths(root, source, h).filter(business).sort(), expected),
    "SCOPE_UNKNOWN_BEHAVIOR_PATH",
  );
  h.requireGate(
    equal(h.gitHashes(root, source, expected), registry.files),
    "SCOPE_SOURCE_BYTES",
  );
  return { registry, sourceAp, registry_sha256: registryRef.integrity_sha256 };
}

export function activeSuccessorScope(root, source, selector, h) {
  if (selector.schema_version === "2.0.0")
    return controlSuccessorScope(root, source, selector, h, {
      validateSuccessorScope,
      reference,
      checkStoredRefs,
      keys,
      equal,
      paths,
      controls,
      selectorPath,
      selector2Keys,
    });
  h.requireGate(
    selector.activation_acceptance_ref !== null,
    "RELEASE_SCOPE_AWAITING_ACCEPTANCE",
  );
  const proof = validateSuccessorScope(root, source, selector.registry_ref, h);
  const registry = proof.registry;
  const ap = reference(
    root,
    source,
    selector.activation_acceptance_ref,
    h,
    true,
  );
  checkStoredRefs(root, source, "", ap, h);
  for (const ref of ap.accepted_validation_chain || [])
    checkStoredRefs(root, source, "", h.readRef(root, ref, true), h);
  h.checkAcceptance(
    root,
    selector.activation_acceptance_ref,
    ap.accepted_candidate.commit_sha,
  );
  h.requireGate(
    ap.work_item_id === registry.scope_work_item_id,
    "SCOPE_ACTIVATION_BINDING",
  );
  const accepted = ap.accepted_candidate.commit_sha;
  h.requireGate(
    h.git(root, "show", "-s", "--format=%T", accepted).toString().trim() ===
      ap.accepted_candidate.tree_sha,
    "SCOPE_ACTIVATION_TREE",
  );
  const registryPath = selector.registry_ref.uri.slice(7);
  h.requireGate(
    h.sha256(h.git(root, "show", accepted + ":" + registryPath)) ===
      selector.registry_ref.integrity_sha256,
    "SCOPE_NOT_IN_ACCEPTED_CANDIDATE",
  );
  h.git(root, "merge-base", "--is-ancestor", accepted, source);
  const oldControls = paths(root, accepted, h).filter(controls).sort();
  h.requireGate(
    equal(oldControls, paths(root, source, h).filter(controls).sort()),
    "SCOPE_UNKNOWN_CONTROL_PATH",
  );
  h.requireGate(
    equal(
      h.gitHashes(root, accepted, oldControls),
      h.gitHashes(root, source, oldControls),
    ),
    "SCOPE_UNACCEPTED_CONTROL_SUCCESSOR",
  );
  // Every authority byte must also be in the accepted control candidate.
  const authorityPaths = paths(root, accepted, h).filter((p) =>
    p.startsWith(registry.evidence_root + "/"),
  );
  h.requireGate(
    authorityPaths.length > 0 &&
      equal(
        h.gitHashes(root, accepted, authorityPaths),
        h.gitHashes(root, source, authorityPaths),
      ),
    "SCOPE_AUTHORITY_DRIFT",
  );
  return {
    scope_id: registry.scope_id,
    candidate_sha: registry.candidate_sha,
    acceptance_ref: selector.activation_acceptance_ref,
    required_items: registry.required_items,
    snapshot_sha256: proof.registry_sha256,
  };
}
