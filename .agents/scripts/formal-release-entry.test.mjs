import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import { historicalCorrectionPreflight } from "./historical-acceptance-correction.mjs";
import {
  entryPath,
  validateReleaseEntry,
  assertOwnAcceptanceDeclaration,
} from "./formal-release-entry.mjs";

const root = process.cwd();
const original = JSON.parse(fs.readFileSync(entryPath));
function rejects(mutate, error) {
  const value = structuredClone(original);
  mutate(value);
  value.integrity_sha256 = canonicalHash(value);
  assert.throws(() => validateReleaseEntry(root, value), error);
}
test("actual accepted registry reaches entry with every missing prerequisite explicit", () => {
  const proof = validateReleaseEntry(root, original);
  assert.equal(proof.registry_acceptance, "AP-038301");
  assert.equal(proof.release_authorized, false);
  const selector = JSON.parse(
    fs.readFileSync(".agents/work-items/evidence/accepted-scope-active.json"),
  );
  if (selector.schema_version === "3.0.0") {
    assert.deepEqual(proof.blockers, [
      "FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE",
    ]);
  } else {
    for (const blocker of historicalCorrectionPreflight(root).blockers)
      assert.ok(proof.blockers.includes(blocker));
    assert.ok(
      !proof.blockers.includes(
        "ENTRY_OWN_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE_REQUIRED",
      ),
    );
    assert.equal(
      proof.blockers.length,
      historicalCorrectionPreflight(root).blockers.length + 1,
    );
    assert.ok(
      proof.blockers.includes(
        "FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR",
      ),
    );
  }
});
test("entry cannot change registry identity while retaining its AP", () =>
  rejects((v) => {
    v.formal_registry_ref = v.original_selector_snapshot_ref;
  }, /FORMAL_ENTRY_REGISTRY_BINDING/));
test("registry acceptance cannot be replaced by the preparation AP", () =>
  rejects((v) => {
    const ap = JSON.parse(
      fs.readFileSync(
        ".agents/work-items/approvals/ACI-0383-owner-final-acceptance.json",
      ),
    );
    const registry = JSON.parse(
      fs.readFileSync(ap.accepted_registry_ref.uri.slice(7)),
    );
    v.registry_acceptance_ref = registry.source_acceptance_ref;
  }, /FORMAL_ENTRY_REGISTRY_ACCEPTANCE/));
test("unaccepted selector snapshot cannot substitute for the original", () =>
  rejects((v) => {
    v.original_selector_snapshot_ref = v.formal_registry_ref;
  }, /FORMAL_ENTRY_ORIGINAL_SELECTOR/));
test("legacy principal cannot be silently resolved", () =>
  rejects((v) => {
    v.historical_principal = "RESOLVED";
  }, /FORMAL_ENTRY_FALSE_HISTORICAL_CLOSURE/));
test("registry AP cannot masquerade as corrective owner signature", () =>
  rejects((v) => {
    v.historical_owner_correction_ref = v.registry_acceptance_ref;
  }, /FORMAL_ENTRY_FALSE_HISTORICAL_CLOSURE/));
test("entry cannot self enable activation", () =>
  rejects((v) => {
    v.activation_authorized = true;
  }, /FORMAL_ENTRY_CANNOT_SELF_ACTIVATE/));
test("unknown override cannot waive the blockers", () =>
  rejects((v) => {
    v.skipHistoricalConflict = true;
  }, /FORMAL_ENTRY_SHAPE/));
test("another control's AP cannot satisfy own acceptance", () =>
  rejects((v) => {
    v.expected_entry_acceptance_path =
      ".agents/work-items/approvals/ACI-0383-owner-final-acceptance.json";
  }, /FORMAL_ENTRY_SELF_APPROVAL_PATH/));
test("actual preflight CLI exits blocked instead of claiming ready", () => {
  const result = spawnSync(
    process.execPath,
    [".agents/scripts/formal-release-entry.mjs", "--preflight"],
    { cwd: root, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FORMAL_RELEASE_BLOCKED/);
  for (const blocker of validateReleaseEntry(root, original).blockers)
    assert.ok(result.stderr.includes(blocker));
});
test("actual CI calls the new preflight and preserves all original release tests and gates", () => {
  const text = fs.readFileSync(
    ".github/workflows/immutable-release.yml",
    "utf8",
  );
  assert.match(
    text,
    /node \.agents\/scripts\/formal-release-entry\.mjs --preflight/,
  );
  for (const command of [
    "node --test .agents/scripts/release-gate.test.mjs .agents/scripts/accepted-scope-successor.test.mjs .agents/scripts/scope-freeze-binding.test.mjs",
    "--test .agents/scripts/source-acceptance-custody.test.mjs",
    "node .agents/scripts/accepted-scope-successor-check.mjs",
    "node .agents/scripts/check-release-gate.mjs",
  ])
    assert.ok(text.includes(command));
  assert.ok(
    text.indexOf("formal-release-entry.mjs --preflight") <
      text.indexOf("accepted-scope-successor-check.mjs"),
  );
});

// Mutations start from the real owner receipt and independent report. These
// copies are test inputs only and never become repository approval records.
function declaration() {
  const own = JSON.parse(
    fs.readFileSync(original.expected_entry_acceptance_path),
  );
  const report = JSON.parse(
    fs.readFileSync(own.accepted_validation_chain[0].uri.slice(7)),
  );
  return { own, report };
}
test("own declaration cannot use implementation principal as reviewer", () => {
  const { own, report } = declaration();
  own.validation_principal = "codex@host";
  report.validation_principal = "codex@host";
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});

test("real scoped owner acceptance recognizes exact retained historical FAIL", () => {
  const { own, report } = declaration();
  assert.equal(report.results.filter((r) => r.status === "FAIL").length, 1);
  assert.doesNotThrow(() => assertOwnAcceptanceDeclaration(own, report));
});
for (const [name, mutate] of [
  [
    "expanded acceptance scope",
    (a) => {
      a.acceptance_scope = "RELEASE_AUTHORIZED";
    },
  ],
  [
    "clinical activation grant",
    (a) => {
      a.clinical_activation_authorized = true;
    },
  ],
  [
    "historical dispute silently resolved",
    (a) => {
      a.historical_principal = "RESOLVED";
    },
  ],
  [
    "missing scoped-out record",
    (a) => {
      a.scoped_out_results = [];
    },
  ],
  [
    "altered candidate and report together",
    (a, v) => {
      a.accepted_candidate.commit_sha = v.commit_or_tree_ref = "2".repeat(40);
    },
  ],
  [
    "extra safety FAIL even if AP scopes it out",
    (a, v) => {
      v.results.push({ command: "safety failed", status: "FAIL" });
      a.scoped_out_results.push(v.results.at(-1));
    },
  ],
  [
    "historical FAIL relabeled PASS",
    (_a, v) => {
      v.results.at(-1).status = "PASS";
    },
  ],
  [
    "review conclusion FAIL",
    (_a, v) => {
      v.conclusion = "FAIL";
    },
  ],
  [
    "retained failure evidence changed",
    (a) => {
      a.scoped_out_results[0].evidence_ref.integrity_sha256 = "0".repeat(64);
    },
  ],
])
  test("own declaration rejects " + name, () => {
    const { own, report } = declaration();
    mutate(own, report);
    // Rehashing a modified declaration/report cannot make it the exact accepted VR.
    report.integrity_sha256 = canonicalHash(report);
    assert.throws(
      () => assertOwnAcceptanceDeclaration(own, report),
      /FORMAL_ENTRY_OWN_/,
    );
  });

function isolatedApprovals(run) {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "aci0385-contract-"));
  try {
    const gitdir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(gitdir.status, 0);
    fs.writeFileSync(
      path.join(sandbox, ".git"),
      "gitdir: " + gitdir.stdout.trim() + "\n",
    );
    const items = path.join(sandbox, ".agents/work-items");
    fs.mkdirSync(items, { recursive: true });
    // Real raw copies stay inside the isolated root; no path-escape exception.
    const copied = new Set();
    function copyRef(name) {
      if (copied.has(name)) return;
      assert.ok(!path.isAbsolute(name) && !name.split("/").includes(".."));
      copied.add(name);
      const target = path.join(sandbox, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(root, name), target);
    }
    function refs(value) {
      if (!value || typeof value !== "object") return;
      if (typeof value.uri === "string" && value.uri.startsWith("repo://"))
        copyRef(value.uri.slice(7));
      for (const child of Object.values(value)) refs(child);
    }
    for (const name of [
      entryPath,
      ".agents/schemas/formal-scope-registry.schema.json",
      ".agents/work-items/evidence/accepted-scope-active.json",
      ...["0382", "0383", "0384", "0385", "0386", "0387"].flatMap((id) => [
        ".agents/work-items/approvals/ACI-" +
          id +
          "-owner-final-acceptance.json",
        ".agents/work-items/evidence/ACI-" + id + "-accepted-freeze.json",
        ".agents/work-items/evidence/ACI-" + id + "/candidate.json",
        ".agents/work-items/validation-reports/ACI-" +
          id +
          "-VR-" +
          id +
          "01.json",
      ]),
      ".agents/work-items/evidence/ACI-0383/formal-registry.json",
      ".agents/work-items/evidence/ACI-0382/registry-preparation.json",
      ".agents/work-items/approvals/ACI-0305-owner-correction-ACI0387.json",
      ".agents/work-items/evidence/ACI-0387/owner-correction-authorization.json",
      ".agents/work-items/ACI-0388.json",
    ]) {
      // These owner-specific originals are absent until a real separate decision.
      if (
        !fs.existsSync(path.join(root, name)) &&
        (name.endsWith("owner-correction-ACI0387.json") ||
          name.endsWith("owner-correction-authorization.json"))
      )
        continue;
      copyRef(name);
      const value = JSON.parse(fs.readFileSync(path.join(root, name)));
      if (name.endsWith("owner-correction-ACI0387.json")) {
        refs(value);
      } else if (name.includes("/approvals/")) {
        for (const key of [
          "authorization_source_ref",
          "accepted_validation_chain",
          "accepted_raw_evidence_refs",
          "accepted_entry_ref",
        ])
          refs(value[key]);
      } else if (
        !name.endsWith("formal-registry.json") &&
        !name.endsWith("registry-preparation.json")
      )
        refs(value);
    }
    const registry = JSON.parse(
      fs.readFileSync(original.formal_registry_ref.uri.slice(7)),
    );
    copyRef(".agents/scripts/scope-evidence-package.py");
    copyRef(".agents/work-items/evidence/ACI-0378/reconcile_inventory.py");
    // Historical record locators are preserved declarations; their real bytes
    // live under the validated custody root, not the legacy displayed paths.
    for (const key of [
      "contract_ref",
      "source_acceptance_ref",
      "preparation_ref",
      "predecessor_registry_ref",
      "historical_reconciliations",
    ])
      refs(registry[key]);
    for (const material of registry.authority_materials)
      copyRef(registry.custody_root + "/" + material.custody_filename);
    fs.cpSync(
      path.join(root, ".agents/work-items/approvals"),
      path.join(items, "approvals"),
      { recursive: true },
    );
    return run(sandbox);
  } finally {
    assert.equal(
      path.dirname(path.resolve(sandbox)),
      path.resolve(os.tmpdir()),
    );
    assert.ok(path.basename(sandbox).startsWith("aci0385-contract-"));
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
}
test("missing actual own receipt restores missing-acceptance blocker", () =>
  isolatedApprovals((sandbox) => {
    fs.unlinkSync(path.join(sandbox, original.expected_entry_acceptance_path));
    const selector = JSON.parse(
      fs.readFileSync(
        path.join(
          sandbox,
          ".agents/work-items/evidence/accepted-scope-active.json",
        ),
      ),
    );
    if (selector.schema_version === "3.0.0") {
      // The v3 control chain additionally requires this exact prior authority.
      assert.throws(
        () => validateReleaseEntry(sandbox, original),
        /FORMAL_COMPAT_REFERENCE_MISSING/,
      );
      return;
    }
    const proof = validateReleaseEntry(sandbox, original);
    assert.ok(
      proof.blockers.includes(
        "ENTRY_OWN_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE_REQUIRED",
      ),
    );
    assert.equal(
      proof.blockers.length,
      historicalCorrectionPreflight(sandbox).blockers.length + 2,
    );
    assert.equal(proof.release_authorized, false);
  }));
test("actual own AP hash tampering is rejected", () =>
  isolatedApprovals((sandbox) => {
    const file = path.join(sandbox, original.expected_entry_acceptance_path);
    const ap = JSON.parse(fs.readFileSync(file));
    ap.acceptance_granted = false;
    fs.writeFileSync(file, JSON.stringify(ap));
    assert.throws(
      () => validateReleaseEntry(sandbox, original),
      /FORMAL_ENTRY_AUTHORITY_HASH/,
    );
  }));
test("rehashing own raw evidence substitution does not bypass source binding", () =>
  isolatedApprovals((sandbox) => {
    const file = path.join(sandbox, original.expected_entry_acceptance_path);
    const ap = JSON.parse(fs.readFileSync(file));
    ap.accepted_entry_ref.integrity_sha256 = "0".repeat(64);
    ap.integrity_sha256 = canonicalHash(ap);
    fs.writeFileSync(file, JSON.stringify(ap));
    assert.throws(
      () => validateReleaseEntry(sandbox, original),
      /FORMAL_ENTRY_OWN_ACCEPTED_FREEZE/,
    );
  }));
test("own declaration cannot borrow a report from another candidate", () => {
  const { own, report } = declaration();
  report.commit_or_tree_ref = "2".repeat(40);
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
test("own declaration cannot turn a failed review into acceptance", () => {
  const { own, report } = declaration();
  report.results[0].status = "FAIL";
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
test("missing own reviewer cannot satisfy the independent declaration", () => {
  const { own, report } = declaration();
  delete own.validation_principal;
  delete report.validation_principal;
  assert.throws(
    () => assertOwnAcceptanceDeclaration(own, report),
    /FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE/,
  );
});
