import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  acceptedScope,
  successorScopePreflight,
  sha256,
} from "./release-gate.mjs";
import {
  validateFormalSelectorCandidate,
  activeFormalSelectorScope,
  assertFormalActivationDeclaration,
  withheldResult,
} from "./formal-scope-compatibility.mjs";
const root = process.cwd(),
  selectorPath = ".agents/work-items/evidence/accepted-scope-active.json";
const command = (at, ...args) =>
  execFileSync("git", args, {
    cwd: at,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 128 * 1024 * 1024,
  })
    .toString()
    .trim();
const source = command(root, "rev-parse", "HEAD"),
  original = JSON.parse(fs.readFileSync(selectorPath));
test("real candidate matches 937 registered business paths and five accepted control versions without activation", () => {
  const proof = validateFormalSelectorCandidate(root, source, original);
  assert.equal(Object.keys(proof.registry.files).length, 937);
  assert.deepEqual(
    proof.control_chain.map((x) => x.work_item_id),
    ["ACI-0383", "ACI-0384", "ACI-0385", "ACI-0386", "ACI-0387"],
  );
  assert.equal(proof.required_items.length, 66);
  assert.equal(proof.activation_pending, true);
  assert.equal(proof.release_authorized, false);
  assert.equal(
    successorScopePreflight(root, source).registry.schema_version,
    "3.0.0",
  );
});
test("real release caller rejects the candidate's null activation acceptance", () => {
  assert.throws(
    () => acceptedScope(root, source),
    /FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE/,
  );
});
for (const [name, mutate, error] of [
  [
    "unknown override",
    (s) => {
      s.skipControlReview = true;
    },
    /SELECTOR_SHAPE/,
  ],
  [
    "missing accepted version",
    (s) => {
      s.prior_control_acceptance_refs.pop();
    },
    /SELECTOR_SHAPE/,
  ],
  [
    "duplicated control acceptance",
    (s) => {
      s.prior_control_acceptance_refs[3] = s.prior_control_acceptance_refs[2];
    },
    /AUTHORITY_PATH/,
  ],
  [
    "preparation AP substituted",
    (s) => {
      s.registry_acceptance_ref = s.prior_control_acceptance_refs[0];
    },
    /AUTHORITY_PATH/,
  ],
  [
    "registry raw hash changed",
    (s) => {
      s.registry_ref.integrity_sha256 = "0".repeat(64);
    },
    /ACCEPTED_REGISTRY/,
  ],
  [
    "wrong work item",
    (s) => {
      s.scope_work_item_id = "ACI-0387";
    },
    /SELECTOR_SHAPE/,
  ],
])
  test("selector rejects " + name, () => {
    const value = structuredClone(original);
    mutate(value);
    assert.throws(
      () => validateFormalSelectorCandidate(root, source, value),
      error,
    );
  });
// Synthetic future declarations exercise only the local activation contract.
function declaration() {
  const ap = {
    work_item_id: "ACI-0388",
    acceptance_type: "OWNER_FINAL_ACCEPTANCE",
    acceptance_granted: true,
    acceptance_principal: "project_owner@ai-clinic-os",
    acceptance_scope: "FORMAL_SCOPE_AND_CONTROL_COMPATIBILITY_ONLY",
    local_scope_activation_authorized: true,
    clinical_activation_authorized: false,
    deployment_authorized: false,
    merge_authorized: false,
    go_live: "WITHHELD",
    implementation_principal: "codex@host",
    validation_principal: "cursor@host",
    accepted_candidate: { commit_sha: source, validation_report: "VR-038801" },
    scoped_out_results: [],
  };
  const vr = {
    work_item_id: "ACI-0388",
    report_id: "VR-038801",
    commit_or_tree_ref: source,
    implementation_principal: "codex@host",
    validation_principal: "cursor@host",
    conclusion: "PASS",
    results: [{ status: "PASS", command: "SYNTHETIC_CONTRACT_TEST_ONLY" }],
  };
  return { ap, vr };
}
test("synthetic accepted declaration retains only the explicitly scoped outside Release failure", () => {
  const { ap, vr } = declaration();
  assert.doesNotThrow(() => assertFormalActivationDeclaration(ap, vr));
  vr.results.push({ status: "FAIL", command: withheldResult });
  ap.scoped_out_results = [vr.results.at(-1)];
  assert.doesNotThrow(() => assertFormalActivationDeclaration(ap, vr));
});
for (const [name, mutate] of [
  [
    "self reviewer",
    (a, v) => {
      a.validation_principal = v.validation_principal = "codex@host";
    },
  ],
  [
    "clinical grant",
    (a) => {
      a.clinical_activation_authorized = true;
    },
  ],
  [
    "wrong candidate report",
    (_a, v) => {
      v.commit_or_tree_ref = "0".repeat(40);
    },
  ],
  [
    "missing local scope authorization",
    (a) => {
      delete a.local_scope_activation_authorized;
    },
  ],
  [
    "extra safety FAIL",
    (a, v) => {
      v.results.push({ command: "SAFETY_FAILED", status: "FAIL" });
      a.scoped_out_results = [v.results.at(-1)];
    },
  ],
])
  test("activation declaration rejects " + name, () => {
    const { ap, vr } = declaration();
    mutate(ap, vr);
    assert.throws(
      () => assertFormalActivationDeclaration(ap, vr),
      /FORMAL_COMPAT_ACTIVATION_/,
    );
  });
function fixture(run) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "aci0388-v3-"));
  try {
    command(root, "clone", "--shared", "--no-checkout", root, temp);
    command(temp, "config", "user.name", "Synthetic compatibility contract");
    command(temp, "config", "user.email", "test@example.invalid");
    command(temp, "update-ref", "--no-deref", "HEAD", source);
    command(temp, "read-tree", source);
    // Only governance files are copied. The full source Git tree stays in the
    // fixture index; explicit metadata adds cannot delete absent business files.
    fs.cpSync(path.join(root, ".agents"), path.join(temp, ".agents"), {
      recursive: true,
    });
    const write = (p, v) => {
      const file = path.join(temp, p);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        typeof v === "string" ? v : JSON.stringify(v) + "\n",
      );
    };
    const ref = (p) => ({
      uri: "repo://" + p,
      integrity_sha256: sha256(fs.readFileSync(path.join(temp, p))),
    });
    const seal = (v) => ({ ...v, integrity_sha256: canonicalHash(v) });
    const commit = (files) => {
      command(temp, "add", "--", ...files);
      command(
        temp,
        "commit",
        "-m",
        "Explicit synthetic metadata contract only",
      );
      return command(temp, "rev-parse", "HEAD");
    };
    return run({ temp, write, ref, seal, commit });
  } finally {
    assert.equal(path.dirname(path.resolve(temp)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temp).startsWith("aci0388-v3-"));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
function activate(f) {
  const { ap, vr } = declaration(),
    vrp = ".agents/work-items/validation-reports/ACI-0388-VR-038801.json",
    app = ".agents/work-items/approvals/ACI-0388-owner-final-acceptance.json",
    auth = ".agents/work-items/evidence/ACI-0388/synthetic-owner-fixture.txt",
    freeze = ".agents/work-items/evidence/ACI-0388-accepted-freeze.json";
  f.write(auth, "SYNTHETIC_CONTRACT_TEST_ONLY_NOT_AN_OWNER_DECISION");
  f.write(vrp, f.seal({ ...vr, evidence: [f.ref(auth)] }));
  f.write(
    app,
    f.seal({
      ...ap,
      accepted_candidate: {
        ...ap.accepted_candidate,
        tree_sha: command(root, "rev-parse", source + "^{tree}"),
      },
      accepted_validation_chain: [f.ref(vrp)],
      authorization_source_ref: f.ref(auth),
      accepted_raw_evidence_refs: [f.ref(auth)],
    }),
  );
  command(f.temp, "tag", "fixture-only-aci0388-control-accepted", source);
  f.write(
    freeze,
    f.seal({
      work_item_id: "ACI-0388",
      candidate_sha: source,
      owner_acceptance_ref: f.ref(app),
      tag: "fixture-only-aci0388-control-accepted",
    }),
  );
  f.write(selectorPath, { ...original, activation_acceptance_ref: f.ref(app) });
  return f.commit([auth, vrp, app, freeze, selectorPath]);
}
test("synthetic metadata activation passes real selector dispatch but grants no Release or clinical authority", () =>
  fixture((f) => {
    const at = activate(f),
      scope = acceptedScope(f.temp, at);
    assert.equal(scope.required_items.length, 66);
    assert.equal(scope.release_authorized, false);
    // Unknown control paths and edited controller bytes remain blocking.
    const poison = ".agents/scripts/unapproved-extra-control.mjs";
    f.write(poison, "export const wrong=true;\n");
    const altered = f.commit([poison]);
    assert.throws(
      () => acceptedScope(f.temp, altered),
      /FORMAL_COMPAT_UNAUTHORIZED_CONTROL_PATH/,
    );
    command(f.temp, "rm", "--", poison);
    command(f.temp, "commit", "-m", "Remove synthetic poison only");
    const changedControl = ".agents/scripts/release-gate.mjs";
    const controlBytes = fs.readFileSync(
      path.join(f.temp, changedControl),
      "utf8",
    );
    f.write(
      changedControl,
      controlBytes + "\n// SYNTHETIC_UNACCEPTED_CONTROL_MUTATION\n",
    );
    const changed = f.commit([changedControl]);
    assert.throws(
      () => acceptedScope(f.temp, changed),
      /FORMAL_COMPAT_UNACCEPTED_CONTROLLER_SUCCESSOR/,
    );
    f.write(changedControl, controlBytes);
    f.commit([changedControl]);
    const unknownBusiness =
      "services/integration/src/synthetic-unregistered-business.ts";
    f.write(unknownBusiness, "export const fixtureOnly=true;\n");
    const added = f.commit([unknownBusiness]);
    assert.throws(
      () => acceptedScope(f.temp, added),
      /FORMAL_COMPAT_UNKNOWN_BUSINESS_PATH/,
    );
    command(f.temp, "rm", "--", unknownBusiness);
    command(f.temp, "commit", "-m", "Remove synthetic business only");
    const businessPath = "services/integration/src/routes/prescriptions.ts";
    const originalBytes = execFileSync(
      "git",
      ["show", source + ":" + businessPath],
      { cwd: root },
    );
    f.write(
      businessPath,
      originalBytes.toString("utf8") +
        "\n// SYNTHETIC_UNACCEPTED_BUSINESS_BYTES\n",
    );
    const edited = f.commit([businessPath]);
    assert.throws(
      () => acceptedScope(f.temp, edited),
      /FORMAL_COMPAT_UNACCEPTED_BUSINESS_BYTES/,
    );
  }));
test("synthetic activation cannot reuse wrong scope or omit signed evidence", () =>
  fixture((f) => {
    const at = activate(f);
    const app =
        ".agents/work-items/approvals/ACI-0388-owner-final-acceptance.json",
      ap = JSON.parse(fs.readFileSync(path.join(f.temp, app)));
    ap.acceptance_scope = "FORMAL_SCOPE_REGISTRY_CONSTRUCTION_ONLY";
    f.write(app, f.seal(ap));
    f.write(selectorPath, {
      ...original,
      activation_acceptance_ref: f.ref(app),
    });
    const invalid = f.commit([app, selectorPath]);
    assert.throws(
      () =>
        activeFormalSelectorScope(
          f.temp,
          invalid,
          JSON.parse(fs.readFileSync(path.join(f.temp, selectorPath))),
        ),
      /ACTIVATION_DECLARATION/,
    );
    assert.ok(at !== invalid);
  }));
test("uncommitted selector bytes are still rejected by actual scope caller", () =>
  fixture((f) => {
    f.write(selectorPath, { ...original, scope_work_item_id: "ACI-0999" });
    assert.throws(
      () => acceptedScope(f.temp, source),
      /SCOPE_UNCOMMITTED_EVIDENCE/,
    );
  }));
