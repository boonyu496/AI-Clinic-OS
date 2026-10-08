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
import { selectorPath } from "./accepted-scope-successor.mjs";

// Disposable local Git and explicit fake decisions prove only this contract.
function fixture({
  denyApp = false,
  supportingApp = false,
  controlSuccessor = false,
} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-scope-v2-test-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
      .toString()
      .trim();
  const write = (p, value) => {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(
      path.join(root, p),
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    );
  };
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p)));
  const ref = (p) => ({
    uri: "repo://" + p,
    integrity_sha256: sha256(fs.readFileSync(path.join(root, p))),
  });
  const seal = (d) => ({ ...d, integrity_sha256: canonicalHash(d) });
  const commit = () => {
    git("add", ".");
    git("commit", "-m", "Explicit synthetic scope fixture");
    return git("rev-parse", "HEAD");
  };
  const work = (id) => ({
    work_item_id: id,
    implementation_principal: "implementer@test",
    allowed_paths: ["apps/*", "services/*", "pnpm-lock.yaml"],
  });
  const wip = (id) => ".agents/work-items/" + id + ".json";
  git("init");
  git("config", "user.name", "Synthetic scope contract");
  git("config", "user.email", "scope@example.invalid");
  write("apps/web/main.ts", "original clinical behavior");
  write("services/core/main.ts", "clinical confirmation required");
  write("pnpm-lock.yaml", "fixture lock");
  write(wip("ACI-0314"), work("ACI-0314"));
  write(wip("ACI-0315"), work("ACI-0315"));
  if (supportingApp) {
    write(
      "evidence/supporting-owner.md",
      "Explicit synthetic implementation authorization.",
    );
    write(wip("ACI-0320"), {
      ...work("ACI-0320"),
      allowed_paths: ["apps/*"],
      human_gate_record: ref("evidence/supporting-owner.md"),
    });
  }
  const base = commit();
  const baselineItems = [
    "W00",
    "0287",
    "0288",
    "0289",
    "0290",
    "0304",
    "0310",
    "0311",
    "drug-import-baseline",
  ];
  const hashes = (sha) =>
    Object.fromEntries(
      git("ls-tree", "-r", "--name-only", sha)
        .split("\n")
        .filter(
          (p) =>
            /^(apps|services|packages)\//.test(p) || p === "pnpm-lock.yaml",
        )
        .map((p) => [
          p,
          sha256(execFileSync("git", ["show", sha + ":" + p], { cwd: root })),
        ]),
    );
  const predecessorPath =
    ".agents/work-items/evidence/ACI-0316-accepted-scope.json";
  write(predecessorPath, {
    candidate_sha: base,
    files: hashes(base),
    required_items: baselineItems,
  });
  write("apps/web/main.ts", "authorized successor clinical behavior");
  write(
    "services/core/migrations/0002_fixture.sql",
    "synthetic additive migration",
  );
  write(wip("ACI-0316"), work("ACI-0316"));
  if (denyApp)
    write(wip("ACI-0316"), {
      ...work("ACI-0316"),
      allowed_paths: ["services/*", "pnpm-lock.yaml"],
    });
  const child = commit();
  const inventoryPath = "evidence/inventory.json";
  const identities = [
    ["ACI-0314", base],
    ["ACI-0315", base],
    ["ACI-0316", child],
  ];
  write(inventoryPath, {
    accepted_successors: identities.map(([work_item_id, candidate_sha]) => ({
      work_item_id,
      candidate_sha,
    })),
  });
  write(wip("ACI-0328"), work("ACI-0328"));
  const source = commit();
  identities.push(["ACI-0328", source]);
  const custody = "evidence/custody";
  function approval(id, sha, prefix = custody) {
    const relative = "evidence/" + id;
    const localRef = (p) => {
      const r = ref(prefix + "/" + p);
      r.uri = "repo://" + p;
      return r;
    };
    write(
      prefix + "/" + relative + "-review.md",
      "Explicit synthetic reviewer evidence, not real acceptance.",
    );
    write(
      prefix + "/" + relative + "-owner.md",
      "Explicit synthetic owner decision, not real authorization.",
    );
    write(
      prefix + "/" + relative + "-vr.json",
      seal({
        report_id: "VR-" + id,
        work_item_id: id,
        conclusion: "PASS",
        commit_or_tree_ref: sha,
        implementation_principal: "implementer@test",
        validation_principal: "reviewer@test",
        results: [
          { status: "PASS", evidence_ref: localRef(relative + "-review.md") },
        ],
      }),
    );
    write(
      prefix + "/" + relative + "-ap.json",
      seal({
        work_item_id: id,
        acceptance_type: "OWNER_FINAL_ACCEPTANCE",
        acceptance_granted: true,
        acceptance_principal: "project_owner@ai-clinic-os",
        implementation_principal: "implementer@test",
        validation_principal: "reviewer@test",
        authorization_source_ref: localRef(relative + "-owner.md"),
        accepted_validation_chain: [localRef(relative + "-vr.json")],
        accepted_candidate: {
          commit_sha: sha,
          tree_sha: git("rev-parse", sha + "^{tree}"),
          validation_report: "VR-" + id,
        },
      }),
    );
    return localRef(relative + "-ap.json");
  }
  const records = identities.map(([id, sha]) => {
    const acceptance_ref = approval(id, sha);
    const tag = "synthetic-freeze-" + id;
    git("tag", tag, sha);
    const frozenWork = "frozen-work/" + id + ".json";
    write(
      custody + "/" + frozenWork,
      execFileSync("git", ["show", sha + ":" + wip(id)], { cwd: root }),
    );
    const localRef = (p) => ({
      uri: "repo://" + p,
      integrity_sha256: ref(custody + "/" + p).integrity_sha256,
    });
    const pinPath = "pins/" + id + ".json";
    write(custody + "/" + pinPath, {
      candidate_sha: sha,
      files: Object.fromEntries(
        Object.entries(hashes(sha)).map(([p, raw_sha256]) => [
          p,
          { raw_sha256 },
        ]),
      ),
    });
    const pin_ref = id === "ACI-0314" ? null : localRef(pinPath);
    const freezePath = "freezes/" + id + ".json";
    write(custody + "/" + freezePath, {
      work_item_id: id,
      candidate_sha: sha,
      tag,
      owner_acceptance_ref: acceptance_ref,
      candidate_pin_ref: pin_ref,
    });
    return {
      work_item_id: id,
      candidate_sha: sha,
      acceptance_ref,
      freeze_ref: localRef(freezePath),
      pin_ref,
      work_item_ref: localRef(frozenWork),
      supporting_work_items: [],
    };
  });
  if (supportingApp) {
    const supportingPath = "frozen-work/ACI-0320.json";
    write(
      custody + "/" + supportingPath,
      execFileSync("git", ["show", child + ":" + wip("ACI-0320")], {
        cwd: root,
      }),
    );
    write(
      custody + "/evidence/supporting-owner.md",
      execFileSync("git", ["show", child + ":evidence/supporting-owner.md"], {
        cwd: root,
      }),
    );
    records[2].supporting_work_items = [
      {
        work_item_id: "ACI-0320",
        work_item_ref: {
          uri: "repo://" + supportingPath,
          integrity_sha256: ref(custody + "/" + supportingPath)
            .integrity_sha256,
        },
      },
    ];
  }
  const registryPath = "evidence/registry-v2.json";
  const registry = seal({
    schema_version: "2.0.0",
    scope_id: "SYNTHETIC-V2",
    candidate_sha: source,
    tree_sha: git("rev-parse", source + "^{tree}"),
    source_acceptance_ref: records.at(-1).acceptance_ref,
    evidence_root: custody,
    predecessor_ref: ref(predecessorPath),
    inventory_ref: ref(inventoryPath),
    records,
    required_items: [
      ...baselineItems,
      "ACI-0316",
      "ACI-0328",
      "ACI-0329",
    ].sort(),
    files: hashes(source),
    scope_work_item_id: "ACI-0329",
  });
  write(registryPath, registry);
  write(".agents/scripts/release-control.mjs", "immutable control fixture");
  const controlsCandidate = commit();
  const activation = approval(
    "ACI-0329",
    controlsCandidate,
    "evidence/activation",
  );
  // Move the synthetic activation's references into its root (production uses root AP).
  const ap = read("evidence/activation/" + activation.uri.slice(7));
  for (const r of [
    ap.authorization_source_ref,
    ...ap.accepted_validation_chain,
  ])
    r.uri = "repo://evidence/activation/" + r.uri.slice(7);
  const vrFile = ap.accepted_validation_chain[0].uri.slice(7);
  const vr = read(vrFile);
  for (const result of vr.results)
    result.evidence_ref.uri =
      "repo://evidence/activation/" + result.evidence_ref.uri.slice(7);
  write(vrFile, seal(vr));
  ap.accepted_validation_chain = [ref(vrFile)];
  const activationPath = "evidence/activation/" + activation.uri.slice(7);
  write(activationPath, seal(ap));
  write(selectorPath, {
    schema_version: "1.0.0",
    registry_ref: ref(registryPath),
    activation_acceptance_ref: ref(activationPath),
  });
  let candidate = commit();
  let controllerCandidate;
  function freezeControl(id, sha, apRef) {
    const tag = "synthetic-control-freeze-" + id;
    git("tag", tag, sha);
    write(
      ".agents/work-items/evidence/" + id + "-accepted-freeze.json",
      seal({
        work_item_id: id,
        candidate_sha: sha,
        tag,
        owner_acceptance_ref: apRef,
      }),
    );
  }
  function rootApproval(id, sha) {
    const prefix = "evidence/controls/" + id;
    const original = approval(id, sha, prefix);
    const file = prefix + "/" + original.uri.slice(7),
      ap = read(file);
    for (const r of [
      ap.authorization_source_ref,
      ...ap.accepted_validation_chain,
    ])
      r.uri = "repo://" + prefix + "/" + r.uri.slice(7);
    const vrFile = ap.accepted_validation_chain[0].uri.slice(7),
      vr = read(vrFile);
    for (const result of vr.results)
      result.evidence_ref.uri =
        "repo://" + prefix + "/" + result.evidence_ref.uri.slice(7);
    write(vrFile, seal(vr));
    ap.accepted_validation_chain = [ref(vrFile)];
    write(file, seal(ap));
    return ref(file);
  }
  if (controlSuccessor) {
    freezeControl("ACI-0329", controlsCandidate, ref(activationPath));
    write(
      ".agents/scripts/source-acceptance-custody.mjs",
      fs.readFileSync(
        new URL("./source-acceptance-custody.mjs", import.meta.url),
        "utf8",
      ),
    );
    const repaired = commit(),
      prior = rootApproval("ACI-0332", repaired);
    freezeControl("ACI-0332", repaired, prior);
    write(
      ".agents/scripts/control-scope-successor.mjs",
      fs.readFileSync(
        new URL("./control-scope-successor.mjs", import.meta.url),
        "utf8",
      ),
    );
    write(selectorPath, {
      schema_version: "2.0.0",
      registry_ref: ref(registryPath),
      activation_acceptance_ref: ref(activationPath),
      prior_control_acceptance_refs: [prior],
      control_activation_acceptance_ref: null,
    });
    controllerCandidate = commit();
    const latest = rootApproval("ACI-0333", controllerCandidate);
    freezeControl("ACI-0333", controllerCandidate, latest);
    write(selectorPath, {
      ...read(selectorPath),
      control_activation_acceptance_ref: latest,
    });
    candidate = commit();
  }
  const changeRegistry = (mutate) => {
    const d = read(registryPath);
    mutate(d);
    write(registryPath, seal(d));
    const s = read(selectorPath);
    s.registry_ref = ref(registryPath);
    write(selectorPath, s);
    return commit();
  };
  const advanceController = () => {
    write(
      ".agents/scripts/future-reviewed.mjs",
      "explicit approved next control",
    );
    const next = commit(),
      nextRef = rootApproval("ACI-0334", next);
    freezeControl("ACI-0334", next, nextRef);
    write(selectorPath, {
      ...read(selectorPath),
      control_activation_acceptance_ref: nextRef,
    });
    return commit();
  };
  return {
    root,
    git,
    write,
    read,
    ref,
    seal,
    commit,
    source,
    candidate,
    registryPath,
    custody,
    records,
    controlsCandidate,
    changeRegistry,
    controllerCandidate,
    advanceController,
  };
}

test("approved versioned scope preserves nine baseline items, legal changes and additive migration", () => {
  const f = fixture();
  const scope = acceptedScope(f.root, f.candidate);
  assert.equal(scope.required_items.length, 12);
  assert.equal(scope.candidate_sha, f.source);
});
for (const [name, mutate, pattern] of [
  ["omit accepted item", (r) => r.records.splice(2, 1), /ITEM_OMISSION/],
  [
    "omit mandatory release item",
    (r) => r.required_items.pop(),
    /REQUIRED_ITEM_OMISSION/,
  ],
  [
    "duplicate required item",
    (r) => r.required_items.push(r.required_items[0]),
    /REQUIRED_ITEM_OMISSION/,
  ],
  [
    "omit protected path",
    (r) => delete r.files["apps/web/main.ts"],
    /FILE_OMISSION/,
  ],
  [
    "invent original file hash",
    (r) => (r.files["apps/web/main.ts"] = "0".repeat(64)),
    /REGISTRY_BYTES/,
  ],
  [
    "replace registered candidate",
    (r) => (r.records[2].candidate_sha = r.records[0].candidate_sha),
    /ACCEPTANCE_BINDING|INVENTORY_VERSION/,
  ],
  [
    "replace original source tree",
    (r) => (r.tree_sha = "0".repeat(40)),
    /SOURCE_TREE/,
  ],
  ["unknown schema field", (r) => (r.permission_bypass = true), /SCOPE_SHAPE/],
])
  test(name, () => {
    const f = fixture();
    const sha = f.changeRegistry(mutate);
    assert.throws(() => successorScopePreflight(f.root, sha), pattern);
  });
test("uncommitted selector cannot change scope", () => {
  const f = fixture();
  f.write(selectorPath, {
    ...f.read(selectorPath),
    activation_acceptance_ref: null,
  });
  assert.throws(() => acceptedScope(f.root, f.candidate), /UNCOMMITTED/);
});
test("draft scope cannot activate", () => {
  const f = fixture();
  f.write(selectorPath, {
    ...f.read(selectorPath),
    activation_acceptance_ref: null,
  });
  const sha = f.commit();
  assert.throws(() => acceptedScope(f.root, sha), /AWAITING_ACCEPTANCE/);
  assert.equal(
    successorScopePreflight(f.root, sha).registry.schema_version,
    "2.0.0",
  );
});
test("new unknown migration remains blocked", () => {
  const f = fixture();
  f.write("services/core/migrations/0003_unknown.sql", "not accepted");
  const sha = f.commit();
  assert.throws(() => acceptedScope(f.root, sha), /UNKNOWN_BEHAVIOR_PATH/);
});
test("unaccepted change to existing clinical bytes remains blocked", () => {
  const f = fixture();
  f.write("apps/web/main.ts", "confirmation removed");
  const sha = f.commit();
  assert.throws(() => acceptedScope(f.root, sha), /SOURCE_BYTES/);
});
test("raw historical owner evidence cannot be edited", () => {
  const f = fixture();
  f.write(f.custody + "/evidence/ACI-0316-owner.md", "edited");
  const sha = f.commit();
  assert.throws(
    () => acceptedScope(f.root, sha),
    /CUSTODY_CHANGED|REFERENCE_BYTES_CHANGED/,
  );
});
test("reviewed control program cannot be patched", () => {
  const f = fixture();
  f.write(".agents/scripts/release-control.mjs", "bypass");
  const sha = f.commit();
  assert.throws(
    () => acceptedScope(f.root, sha),
    /UNACCEPTED_CONTROL_SUCCESSOR/,
  );
});
test("unknown new control program remains blocked", () => {
  const f = fixture();
  f.write("infra/new-control.mjs", "unknown");
  const sha = f.commit();
  assert.throws(() => acceptedScope(f.root, sha), /UNKNOWN_CONTROL_PATH/);
});
test("altered synthetic freeze tag is rejected", () => {
  const f = fixture();
  f.git("tag", "-f", "synthetic-freeze-ACI-0316", f.source);
  assert.throws(() => acceptedScope(f.root, f.candidate), /FROZEN_TAG/);
});
test("changed schema registry cannot borrow old control approval", () => {
  const f = fixture();
  const sha = f.changeRegistry((r) => (r.scope_id = "NEW-UNACCEPTED-VERSION"));
  assert.throws(() => acceptedScope(f.root, sha), /NOT_IN_ACCEPTED_CANDIDATE/);
});
test("accepted source outside its authorized WorkItem scope is denied", () => {
  const f = fixture({ denyApp: true });
  assert.throws(
    () => successorScopePreflight(f.root, f.candidate),
    /UNAUTHORIZED_PATH/,
  );
});
test("uncommitted activation reviewer evidence cannot grant trust", () => {
  const f = fixture();
  f.write(
    "evidence/activation/evidence/ACI-0329-review.md",
    "uncommitted fake review",
  );
  assert.throws(
    () => acceptedScope(f.root, f.candidate),
    /UNCOMMITTED_EVIDENCE|REFERENCE_BYTES_CHANGED/,
  );
});
test("broadened historical WorkItem must match the original reviewed blob", () => {
  const f = fixture();
  const p = f.custody + "/frozen-work/ACI-0316.json";
  f.write(p, { ...f.read(p), allowed_paths: ["*"] });
  const sha = f.changeRegistry((r) => {
    r.records[2].work_item_ref.integrity_sha256 = f.ref(p).integrity_sha256;
  });
  assert.throws(
    () => successorScopePreflight(f.root, sha),
    /WORK_ITEM_NOT_REVIEWED/,
  );
});
test("historical independent review raw bytes cannot change", () => {
  const f = fixture();
  f.write(f.custody + "/evidence/ACI-0316-vr.json", {
    ...f.read(f.custody + "/evidence/ACI-0316-vr.json"),
    conclusion: "FAIL",
  });
  const sha = f.commit();
  assert.throws(
    () => successorScopePreflight(f.root, sha),
    /CUSTODY_CHANGED|REFERENCE_BYTES_CHANGED/,
  );
});
test("cumulative accepted candidate uses original supporting implementation authorization", () => {
  const f = fixture({ denyApp: true, supportingApp: true });
  assert.equal(
    successorScopePreflight(f.root, f.candidate).registry.required_items.length,
    12,
  );
});
test("missing supporting authorization cannot permit cumulative changes", () => {
  const f = fixture({ denyApp: true, supportingApp: true });
  const sha = f.changeRegistry((r) => {
    r.records[2].supporting_work_items = [];
  });
  assert.throws(
    () => successorScopePreflight(f.root, sha),
    /UNAUTHORIZED_PATH/,
  );
});
test("supporting WorkItem cannot broaden its original reviewed permissions", () => {
  const f = fixture({ denyApp: true, supportingApp: true });
  const p = f.custody + "/frozen-work/ACI-0320.json";
  f.write(p, { ...f.read(p), allowed_paths: ["services/*", "apps/*"] });
  const sha = f.changeRegistry((r) => {
    r.records[2].supporting_work_items[0].work_item_ref.integrity_sha256 =
      f.ref(p).integrity_sha256;
  });
  assert.throws(
    () => successorScopePreflight(f.root, sha),
    /WORK_ITEM_NOT_REVIEWED/,
  );
});
test("supporting implementation authorization raw bytes are immutable", () => {
  const f = fixture({ denyApp: true, supportingApp: true });
  f.write(f.custody + "/evidence/supporting-owner.md", "changed authorization");
  const sha = f.commit();
  assert.throws(() => successorScopePreflight(f.root, sha), /CUSTODY_CHANGED/);
});
test("selector2 preserves every baseline item and includes accepted control versions", () => {
  const f = fixture({ controlSuccessor: true });
  const scope = acceptedScope(f.root, f.candidate);
  assert.equal(scope.required_items.length, 14);
  for (const id of ["ACI-0329", "ACI-0332", "ACI-0333"])
    assert.ok(scope.required_items.includes(id));
  assert.equal(
    scope.acceptance_ref.integrity_sha256,
    f.read(selectorPath).control_activation_acceptance_ref.integrity_sha256,
  );
});
test("selector2 subsequent controllers retain the preceding controller obligation", () => {
  const f = fixture({ controlSuccessor: true });
  const scope = acceptedScope(f.root, f.advanceController());
  assert.equal(scope.required_items.length, 15);
  for (const id of ["ACI-0329", "ACI-0332", "ACI-0333", "ACI-0334"])
    assert.ok(scope.required_items.includes(id));
});
for (const [name, mutate, pattern] of [
  [
    "unaccepted controller stays withheld",
    (f) => {
      f.write(selectorPath, {
        ...f.read(selectorPath),
        control_activation_acceptance_ref: null,
      });
    },
    /RELEASE_CONTROL_AWAITING_ACCEPTANCE/,
  ],
  [
    "old F01 AP cannot approve new selector2 code",
    (f) => {
      const s = f.read(selectorPath);
      s.control_activation_acceptance_ref = s.prior_control_acceptance_refs[0];
      f.write(selectorPath, s);
    },
    /SCOPE_SHAPE|CONTROL_SCOPE_NOT_REGISTERED/,
  ],
  [
    "omit prior accepted control item",
    (f) => {
      f.write(selectorPath, {
        ...f.read(selectorPath),
        prior_control_acceptance_refs: [],
      });
    },
    /CONTROL_SCOPE_NOT_REGISTERED/,
  ],
  [
    "duplicate prior accepted control item",
    (f) => {
      const s = f.read(selectorPath);
      s.prior_control_acceptance_refs.push(s.prior_control_acceptance_refs[0]);
      f.write(selectorPath, s);
    },
    /CONTROL_SCOPE_NOT_REGISTERED|CONTROL_SCOPE_DUPLICATE/,
  ],
  [
    "change already accepted business registry",
    (f) => {
      const d = f.read(f.registryPath);
      d.scope_id = "changed";
      f.write(f.registryPath, f.seal(d));
      f.write(selectorPath, {
        ...f.read(selectorPath),
        registry_ref: f.ref(f.registryPath),
      });
    },
    /CONTROL_SCOPE_REGISTRY/,
  ],
  [
    "remove a baseline mandatory item",
    (f) => {
      const d = f.read(f.registryPath);
      d.required_items.pop();
      f.write(f.registryPath, f.seal(d));
      f.write(selectorPath, {
        ...f.read(selectorPath),
        registry_ref: f.ref(f.registryPath),
      });
    },
    /REQUIRED_ITEM_OMISSION/,
  ],
  [
    "unknown new control path",
    (f) => {
      f.write("infra/unapproved.mjs", "unapproved control");
    },
    /SCOPE_UNKNOWN_CONTROL_PATH/,
  ],
  [
    "change reviewed control bytes",
    (f) => {
      f.write(
        ".agents/scripts/control-scope-successor.mjs",
        "permission bypass",
      );
    },
    /SCOPE_UNACCEPTED_CONTROL_SUCCESSOR/,
  ],
  [
    "new unaccepted business migration",
    (f) => {
      f.write("services/core/migrations/9999_unknown.sql", "not accepted");
    },
    /UNKNOWN_BEHAVIOR_PATH/,
  ],
  [
    "change reviewed clinical behavior",
    (f) => {
      f.write("apps/web/main.ts", "confirmation removed");
    },
    /SOURCE_BYTES/,
  ],
  [
    "latest control raw approval edit",
    (f) => {
      const p = f
        .read(selectorPath)
        .control_activation_acceptance_ref.uri.slice(7);
      f.write(p, { ...f.read(p), extra: true });
    },
    /SCOPE_REFERENCE_CHANGED/,
  ],
  [
    "frozen latest control tag drift",
    (f) => {
      f.git(
        "tag",
        "-f",
        "synthetic-control-freeze-ACI-0333",
        f.controlsCandidate,
      );
    },
    /CONTROL_SCOPE_FROZEN_TAG/,
  ],
  [
    "missing control freeze receipt",
    (f) => {
      fs.unlinkSync(
        path.join(
          f.root,
          ".agents/work-items/evidence/ACI-0333-accepted-freeze.json",
        ),
      );
    },
    /CONTROL_SCOPE_UNREADABLE/,
  ],
])
  test("selector2 " + name, () => {
    const f = fixture({ controlSuccessor: true });
    mutate(f);
    const sha = f.git("status", "--porcelain") ? f.commit() : f.candidate;
    assert.throws(() => acceptedScope(f.root, sha), pattern);
  });
