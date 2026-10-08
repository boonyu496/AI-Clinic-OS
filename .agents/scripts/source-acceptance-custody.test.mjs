import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  sha256,
  cleanSource,
  acceptedScope,
  deploymentPreflight,
} from "./release-gate.mjs";
import * as production from "../../infra/operations/release/release-production.mjs";

// Real POSIX files/Git with explicitly synthetic AP/VR, signature and artifact
// fixtures. No containers, providers, patient records or production operations.
assert.equal(process.platform, "linux", "Run custody contract tests on Linux");
assert.equal(
  process.getuid(),
  0,
  "Root ownership is tested in a task-local fixture",
);
const roots = [];
const seal = (d) => ({ ...d, integrity_sha256: canonicalHash(d) });
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-custody-test-"));
  roots.push(root);
  const sourceRoot = path.join(root, "source"),
    custody = path.join(root, "custody");
  fs.mkdirSync(sourceRoot);
  fs.mkdirSync(custody);
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: sourceRoot,
      stdio: ["ignore", "pipe", "pipe"],
    })
      .toString()
      .trim();
  const write = (folder, p, v) => {
    fs.mkdirSync(path.dirname(path.join(folder, p)), { recursive: true });
    fs.writeFileSync(
      path.join(folder, p),
      typeof v === "string" ? v : JSON.stringify(v),
    );
  };
  const ref = (folder, p) => ({
    uri: "repo://" + p,
    integrity_sha256: sha256(fs.readFileSync(path.join(folder, p))),
  });
  function acceptance(folder, candidate, tree) {
    const apPath =
      folder === custody ? "evidence/final-ap.json" : "evidence/ap.json";
    write(
      folder,
      "evidence/owner.md",
      "Explicit synthetic owner decision; not clinical or production authorization.",
    );
    write(
      folder,
      "evidence/review.md",
      "Explicit synthetic independent contract evidence.",
    );
    write(
      folder,
      "evidence/vr.json",
      seal({
        report_id: "VR-FIXTURE",
        work_item_id: "ACI-FIXTURE",
        conclusion: "PASS",
        commit_or_tree_ref: candidate,
        implementation_principal: "implementer@test",
        validation_principal: "reviewer@test",
        results: [
          { status: "PASS", evidence_ref: ref(folder, "evidence/review.md") },
        ],
      }),
    );
    write(
      folder,
      apPath,
      seal({
        work_item_id: "ACI-FIXTURE",
        acceptance_type: "OWNER_FINAL_ACCEPTANCE",
        acceptance_granted: true,
        acceptance_principal: "project_owner@ai-clinic-os",
        implementation_principal: "implementer@test",
        validation_principal: "reviewer@test",
        authorization_source_ref: ref(folder, "evidence/owner.md"),
        accepted_validation_chain: [ref(folder, "evidence/vr.json")],
        accepted_candidate: {
          commit_sha: candidate,
          tree_sha: tree,
          validation_report: "VR-FIXTURE",
        },
      }),
    );
    return ref(folder, apPath);
  }
  git("init");
  git("config", "user.name", "Explicit synthetic custody fixture");
  git("config", "user.email", "custody@example.invalid");
  write(sourceRoot, "pnpm-lock.yaml", "fixture lock");
  write(sourceRoot, "apps/web/main.ts", "clinician confirmation retained");
  const inclusionPath =
    ".agents/work-items/evidence/ACI-0315-inclusion-map.json";
  const items = ["0287", "0288", "0289", "0290", "0304", "0310", "0311"];
  write(sourceRoot, inclusionPath, { sources: items.map((id) => ({ id })) });
  git("add", ".");
  git("commit", "-m", "Synthetic source facts");
  const base = git("rev-parse", "HEAD"),
    baseTree = git("rev-parse", "HEAD^{tree}");
  const baseAp = acceptance(sourceRoot, base, baseTree);
  write(
    sourceRoot,
    ".agents/work-items/evidence/ACI-0316-accepted-scope.json",
    {
      scope_id: "SYNTHETIC",
      candidate_sha: base,
      tree_sha: baseTree,
      acceptance_ref: baseAp,
      inclusion_ref: ref(sourceRoot, inclusionPath),
      required_items: ["W00", ...items, "drug-import-baseline"],
      files: Object.fromEntries(
        ["apps/web/main.ts", "pnpm-lock.yaml"].map((p) => [
          p,
          sha256(fs.readFileSync(path.join(sourceRoot, p))),
        ]),
      ),
    },
  );
  git("add", ".");
  git("commit", "-m", "Synthetic accepted source registration");
  const candidate = git("rev-parse", "HEAD"),
    source = cleanSource(sourceRoot, candidate),
    scope = acceptedScope(sourceRoot, candidate);
  const apRef = acceptance(custody, candidate, source.tree_sha);
  const digest = sha256("synthetic artifact");
  const versions = {
    tenant_id: "ten_fixture",
    clinic_id: "cli_fixture",
    configuration: { version: "fixture", sha256: digest },
    knowledge: { version: "fixture", sha256: digest },
    rules: { version: "fixture", sha256: digest },
  };
  const manifest = seal({
    schema_version: "1.0.0",
    status: "CANDIDATE_BUILD",
    release_id: "synthetic-custody-fixture",
    target_environment: "https://clinic.boonai.cn",
    source,
    accepted_scope: scope,
    versions,
    build: {
      method: "GIT_ARCHIVE_DOCKER",
      parameters: "FROZEN_LOCKFILE_DEFAULT",
    },
    artifacts: {
      web: {
        image_id: "sha256:" + digest,
        archive_file: "web.tar",
        archive_sha256: digest,
        files: {
          "index.js": digest,
          "source-revision": sha256(candidate + "\n"),
        },
      },
      integration: {
        image_id: "sha256:" + digest,
        archive_file: "integration.tar",
        archive_sha256: digest,
        files: { "index.js": digest, "migrations/0001_fixture.sql": digest },
      },
    },
    migrations: { "0001_fixture.sql": digest },
  });
  const now = Date.parse("2026-10-08T04:00:00Z"),
    trust = { keys: [] },
    keys = {};
  for (const [purpose, principal] of [
    ["DEPLOY_APPROVAL", "project_owner@ai-clinic-os"],
    ["BACKUP_RESTORE", "backup@test"],
  ]) {
    keys[purpose] = generateKeyPairSync("ed25519");
    trust.keys.push({
      purpose,
      principal,
      key_id: purpose,
      public_key: keys[purpose].publicKey.export({
        type: "spki",
        format: "pem",
      }),
    });
  }
  const signed = (purpose, fields) => {
    const p = {
      purpose,
      principal: trust.keys.find((k) => k.purpose === purpose).principal,
      key_id: purpose,
      subject_sha256: manifest.integrity_sha256,
      target_environment: manifest.target_environment,
      issued_at: new Date(now - 1000).toISOString(),
      expires_at: new Date(now + 10000).toISOString(),
      ...fields,
    };
    return {
      ...p,
      signature: sign(
        null,
        Buffer.from(canonicalHash(p)),
        keys[purpose].privateKey,
      ).toString("base64"),
    };
  };
  const ev = (name) => ({ file: "synthetic/" + name, sha256: digest });
  const documents = {
    source_acceptance_ref: apRef,
    backup: signed("BACKUP_RESTORE", {
      result: "PASS",
      backup_sha256: digest,
      restore_test_sha256: digest,
      rollback_release_id: "old-fixture",
      rollback_manifest_sha256: digest,
      forward_compatible: true,
      database_policy: "NO_AUTOMATIC_DOWNGRADE",
      write_stop_enforced: true,
      evidence: {
        backup: ev("backup"),
        restore: ev("restore"),
        stop_write: ev("stop"),
      },
    }),
  };
  const reindex = (mutate = () => {}) => {
    fs.chmodSync(custody, 0o755);
    fs.chmodSync(path.join(custody, "evidence"), 0o755);
    const index = {
      schema_version: "1.0.0",
      source: { commit_sha: candidate, tree_sha: source.tree_sha },
      acceptance_ref: documents.source_acceptance_ref,
      files: Object.fromEntries(
        [
          "evidence/final-ap.json",
          "evidence/vr.json",
          "evidence/owner.md",
          "evidence/review.md",
        ].map((p) => [p, sha256(fs.readFileSync(path.join(custody, p)))]),
      ),
    };
    mutate(index);
    write(custody, "custody-index.json", seal(index));
    documents.source_acceptance_custody = {
      schema_version: "1.0.0",
      root: custody,
      index_ref: ref(custody, "custody-index.json"),
    };
    documents.approval = signed("DEPLOY_APPROVAL", {
      release_id: manifest.release_id,
      versions,
      required_items: scope.required_items,
      source_acceptance_custody_sha256:
        documents.source_acceptance_custody.index_ref.integrity_sha256,
    });
    for (const p of [
      "custody-index.json",
      "evidence/final-ap.json",
      "evidence/vr.json",
      "evidence/owner.md",
      "evidence/review.md",
    ])
      fs.chmodSync(path.join(custody, p), 0o444);
    fs.chmodSync(path.join(custody, "evidence"), 0o555);
    fs.chmodSync(custody, 0o555);
  };
  reindex();
  const run = () =>
    production.releaseSourcePreflight
      ? production.releaseSourcePreflight(
          sourceRoot,
          manifest,
          documents,
          trust,
          now,
        )
      : deploymentPreflight(manifest, documents, trust, sourceRoot, now);
  return {
    root,
    sourceRoot,
    custody,
    source,
    candidate,
    manifest,
    documents,
    trust,
    now,
    git,
    write,
    ref,
    reindex,
    signed,
    run,
  };
}
test.after(() => {
  for (const root of roots) {
    assert.equal(path.dirname(root), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("clinic-custody-test-"));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("F01 clean exact source plus post-signoff external AP/VR is reachable without dirtying Git", () => {
  const f = fixture();
  assert.equal(typeof production.releaseSourcePreflight, "function");
  assert.deepEqual(cleanSource(f.sourceRoot, f.candidate), f.source);
  assert.equal(
    f.git(
      "ls-tree",
      "--name-only",
      f.candidate,
      "--",
      "evidence/final-ap.json",
    ),
    "",
  );
  // The AP in Git accepts the ancestor, while the post-signoff AP in custody
  // accepts this final source; it never enters the clean source checkout.
  const original = JSON.parse(f.git("show", f.candidate + ":evidence/ap.json"));
  assert.notEqual(original.accepted_candidate.commit_sha, f.candidate);
  assert.equal(f.run().approval.principal, "project_owner@ai-clinic-os");
  assert.deepEqual(cleanSource(f.sourceRoot, f.candidate), f.source);
  if (process.env.ACI0332_SCHEMA_EXPORT_DIR) {
    const folder = process.env.ACI0332_SCHEMA_EXPORT_DIR;
    assert.equal(path.basename(folder), "aci0332-validation-fixture");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "index.json"),
      fs.readFileSync(path.join(f.custody, "custody-index.json")),
    );
    fs.writeFileSync(
      path.join(folder, "descriptor.json"),
      JSON.stringify(f.documents.source_acceptance_custody),
    );
  }
});
function edit(f, name, mutate, controlled = true) {
  const p = path.join(f.custody, name);
  const value = JSON.parse(fs.readFileSync(p));
  mutate(value);
  fs.chmodSync(p, 0o644);
  f.write(f.custody, name, controlled ? seal(value) : value);
  return f.ref(f.custody, name);
}
function editAp(f, mutate, controlled = true) {
  f.documents.source_acceptance_ref = edit(
    f,
    "evidence/final-ap.json",
    mutate,
    controlled,
  );
  f.reindex();
}
function editVr(f, mutate) {
  const ref = edit(f, "evidence/vr.json", mutate);
  editAp(f, (ap) => {
    ap.accepted_validation_chain = [ref];
  });
}
for (const [name, mutate, pattern] of [
  [
    "missing custody cannot downgrade signed external authority to legacy",
    (f) => {
      delete f.documents.source_acceptance_custody;
    },
    /CUSTODY_SHAPE/,
  ],
  [
    "external custody must be included in owner signature",
    (f) => {
      f.documents.approval = f.signed("DEPLOY_APPROVAL", {
        release_id: f.manifest.release_id,
        versions: f.manifest.versions,
        required_items: f.manifest.accepted_scope.required_items,
      });
    },
    /CUSTODY_APPROVAL_BINDING/,
  ],
  [
    "unsigned custody digest edit rejected",
    (f) => {
      f.documents.approval.source_acceptance_custody_sha256 = "0".repeat(64);
    },
    /SIGNATURE_REJECTED/,
  ],
  [
    "wrong AP URI rejected",
    (f) => {
      f.documents.source_acceptance_ref.uri = "repo://evidence/ap.json";
    },
    /CUSTODY_AP_BINDING/,
  ],
  [
    "wrong custody source SHA rejected",
    (f) => {
      f.reindex((d) => {
        d.source.commit_sha = "0".repeat(40);
      });
    },
    /CUSTODY_SOURCE_BINDING/,
  ],
  [
    "wrong custody source tree rejected",
    (f) => {
      f.reindex((d) => {
        d.source.tree_sha = "0".repeat(40);
      });
    },
    /CUSTODY_SOURCE_BINDING/,
  ],
  [
    "wrong AP source SHA rejected",
    (f) =>
      editAp(f, (ap) => {
        ap.accepted_candidate.commit_sha = "0".repeat(40);
      }),
    /ACCEPTANCE_BINDING/,
  ],
  [
    "wrong AP tree rejected",
    (f) =>
      editAp(f, (ap) => {
        ap.accepted_candidate.tree_sha = "0".repeat(40);
      }),
    /CUSTODY_TREE_BINDING/,
  ],
  [
    "stale AP self hash rejected",
    (f) =>
      editAp(
        f,
        (ap) => {
          ap.recording_clerk = "changed";
        },
        false,
      ),
    /CONTROLLED_HASH_CHANGED/,
  ],
  [
    "implementation cannot self-review",
    (f) =>
      editAp(f, (ap) => {
        ap.validation_principal = ap.implementation_principal;
      }),
    /ACCEPTANCE_BINDING/,
  ],
  [
    "wrong owner principal rejected",
    (f) =>
      editAp(f, (ap) => {
        ap.acceptance_principal = "ordinary-admin@test";
      }),
    /ACCEPTANCE_BINDING/,
  ],
  [
    "wrong independent review source rejected",
    (f) =>
      editVr(f, (vr) => {
        vr.commit_or_tree_ref = "0".repeat(40);
      }),
    /INDEPENDENT_REVIEW_BINDING/,
  ],
  [
    "failed independent review rejected",
    (f) =>
      editVr(f, (vr) => {
        vr.conclusion = "FAIL";
      }),
    /INDEPENDENT_REVIEW_BINDING/,
  ],
  [
    "raw AP edit rejected",
    (f) => {
      const p = path.join(f.custody, "evidence/final-ap.json");
      fs.chmodSync(p, 0o644);
      fs.appendFileSync(p, " ");
      fs.chmodSync(p, 0o444);
    },
    /CUSTODY_BYTES_CHANGED/,
  ],
  [
    "raw review evidence edit rejected",
    (f) => {
      const p = path.join(f.custody, "evidence/review.md");
      fs.chmodSync(p, 0o644);
      fs.writeFileSync(p, "changed");
      fs.chmodSync(p, 0o444);
    },
    /CUSTODY_BYTES_CHANGED/,
  ],
  [
    "index path escape rejected",
    (f) => {
      f.documents.source_acceptance_custody.index_ref.uri =
        "repo://../index.json";
    },
    /UNSAFE_PATH/,
  ],
  [
    "declared evidence path escape rejected",
    (f) => {
      f.reindex((d) => {
        d.files["../escape.md"] = "0".repeat(64);
      });
    },
    /UNSAFE_PATH/,
  ],
  [
    "nested AP evidence path escape rejected",
    (f) =>
      editAp(f, (ap) => {
        ap.authorization_source_ref.uri = "repo://../owner.md";
      }),
    /UNSAFE_PATH/,
  ],
  [
    "custody cannot overlap the source",
    (f) => {
      f.documents.source_acceptance_custody.root = f.sourceRoot;
    },
    /CUSTODY_SOURCE_OVERLAP/,
  ],
  [
    "custody cannot contain source as a descendant",
    (f) => {
      f.documents.source_acceptance_custody.root = f.root;
    },
    /CUSTODY_SOURCE_OVERLAP/,
  ],
  [
    "root symlink rejected",
    (f) => {
      const p = path.join(f.root, "linked-custody");
      fs.symlinkSync(f.custody, p);
      f.documents.source_acceptance_custody.root = p;
    },
    /CUSTODY_ROOT_SYMLINK/,
  ],
  [
    "file symlink rejected",
    (f) => {
      fs.chmodSync(f.custody, 0o755);
      fs.symlinkSync(
        path.join(f.custody, "evidence/review.md"),
        path.join(f.custody, "alias.md"),
      );
      fs.chmodSync(f.custody, 0o555);
    },
    /CUSTODY_FILE_TYPE/,
  ],
  [
    "hard link alias rejected",
    (f) => {
      fs.chmodSync(f.custody, 0o755);
      fs.linkSync(
        path.join(f.custody, "evidence/review.md"),
        path.join(f.custody, "alias.md"),
      );
      fs.chmodSync(f.custody, 0o555);
    },
    /CUSTODY_FILE_LIMIT/,
  ],
  [
    "writable custody root rejected",
    (f) => fs.chmodSync(f.custody, 0o755),
    /CUSTODY_MUTABLE_OR_UNOWNED/,
  ],
  [
    "writable evidence directory rejected",
    (f) => fs.chmodSync(path.join(f.custody, "evidence"), 0o755),
    /CUSTODY_MUTABLE_OR_UNOWNED/,
  ],
  [
    "writable evidence file rejected",
    (f) => fs.chmodSync(path.join(f.custody, "evidence/final-ap.json"), 0o644),
    /CUSTODY_MUTABLE_OR_UNOWNED/,
  ],
  [
    "non-root evidence owner rejected",
    (f) =>
      fs.chownSync(path.join(f.custody, "evidence/final-ap.json"), 1000, 1000),
    /CUSTODY_MUTABLE_OR_UNOWNED/,
  ],
  [
    "replaceable custody parent rejected",
    (f) => fs.chmodSync(f.root, 0o777),
    /CUSTODY_UNTRUSTED_PARENT/,
  ],
  [
    "missing evidence rejected",
    (f) => {
      fs.chmodSync(path.join(f.custody, "evidence"), 0o755);
      fs.unlinkSync(path.join(f.custody, "evidence/owner.md"));
      fs.chmodSync(path.join(f.custody, "evidence"), 0o555);
    },
    /CUSTODY_INVENTORY/,
  ],
  [
    "unknown file rejected",
    (f) => {
      fs.chmodSync(f.custody, 0o755);
      f.write(f.custody, "extra.md", "unlisted");
      fs.chmodSync(path.join(f.custody, "extra.md"), 0o444);
      fs.chmodSync(f.custody, 0o555);
    },
    /CUSTODY_INVENTORY/,
  ],
  [
    "unrelated indexed authority file rejected",
    (f) => {
      fs.chmodSync(f.custody, 0o755);
      f.write(f.custody, "extra.md", "not part of the AP graph");
      fs.chmodSync(path.join(f.custody, "extra.md"), 0o444);
      f.reindex((d) => {
        d.files["extra.md"] = sha256(
          fs.readFileSync(path.join(f.custody, "extra.md")),
        );
      });
    },
    /CUSTODY_INVENTORY/,
  ],
  [
    "unknown descriptor fields rejected",
    (f) => {
      f.documents.source_acceptance_custody.bypass = true;
    },
    /CUSTODY_SHAPE/,
  ],
  [
    "malformed or unreadable index rejected",
    (f) => {
      const p = path.join(f.custody, "custody-index.json");
      fs.chmodSync(p, 0o644);
      fs.writeFileSync(p, "{");
      fs.chmodSync(p, 0o444);
      f.documents.source_acceptance_custody.index_ref = f.ref(
        f.custody,
        "custody-index.json",
      );
      f.documents.approval = f.signed("DEPLOY_APPROVAL", {
        release_id: f.manifest.release_id,
        versions: f.manifest.versions,
        required_items: f.manifest.accepted_scope.required_items,
        source_acceptance_custody_sha256:
          f.documents.source_acceptance_custody.index_ref.integrity_sha256,
      });
    },
    /CUSTODY_UNREADABLE/,
  ],
  [
    "dirty source remains rejected",
    (f) => {
      f.write(f.sourceRoot, "apps/web/main.ts", "unauthorized change");
    },
    /DIRTY_SOURCE/,
  ],
  [
    "wrong source head rejected",
    (f) => {
      f.write(f.sourceRoot, "new-file", "unaccepted");
      f.git("add", ".");
      f.git("commit", "-m", "Synthetic wrong source head");
    },
    /SOURCE_HEAD_MISMATCH/,
  ],
])
  test(name, () => {
    const f = fixture();
    mutate(f);
    assert.throws(f.run, pattern);
    // The real source preflight has no start/switch/readback/deploy effect.
    assert.equal(fs.existsSync(path.join(f.root, "release-output")), false);
  });
test("classified VR references retain raw and independent validation", () => {
  const f = fixture();
  editVr(f, (vr) => {
    vr.results[0].evidence_ref.kind = "test";
    vr.results[0].evidence_ref.classification = "NO_PATIENT_DATA";
  });
  assert.equal(f.run().approval.principal, "project_owner@ai-clinic-os");
  assert.deepEqual(cleanSource(f.sourceRoot, f.candidate), f.source);
});
for (const failure of ["EIO", "ETIMEDOUT"])
  test(
    "custody read " + failure + " fails closed with no sensitive diagnostic",
    () => {
      const f = fixture(),
        original = fs.readFileSync;
      try {
        fs.readFileSync = (file, ...args) => {
          if (file === path.join(f.custody, "custody-index.json"))
            throw Object.assign(
              new Error("synthetic confidential IO diagnostic"),
              { code: failure },
            );
          return original(file, ...args);
        };
        assert.throws(
          f.run,
          (error) => error.message === "SOURCE_CUSTODY_UNREADABLE",
        );
        assert.equal(fs.existsSync(path.join(f.root, "release-output")), false);
      } finally {
        fs.readFileSync = original;
      }
    },
  );
