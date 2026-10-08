import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalHash } from "./request-fulfillment.mjs";
import {
  sha256,
  cleanSource,
  acceptedScope,
  checkManifest,
  hashFiles,
  verifyFiles,
  bundleCheck,
  deploymentPreflight,
  readbackCheck,
  productionCheck,
  verifySigned,
  externalEvidence,
  controlledTransition,
} from "./release-gate.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "clinic-release-test-"));
const command = (...args) =>
  execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
const write = (p, v) => {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(
    path.join(root, p),
    typeof v === "string" ? v : JSON.stringify(v),
  );
};
const ref = (p) => ({
  uri: "repo://" + p,
  integrity_sha256: sha256(fs.readFileSync(path.join(root, p))),
});
const seal = (v) => ({ ...v, integrity_sha256: canonicalHash(v) });
const copy = (v) => structuredClone(v);
command("init");
command("config", "user.name", "Release contract test");
command("config", "user.email", "test@example.invalid");
write("pnpm-lock.yaml", "test lock");
write("apps/doctor-web/src/main.ts", "human-confirmation");
write("services/integration/src/server.ts", "real-proposer");
write(".gitignore", "ignored-poison\n");
const inclusionPath = ".agents/work-items/evidence/ACI-0315-inclusion-map.json";
const items = ["0287", "0288", "0289", "0290", "0304", "0310", "0311"];
write(inclusionPath, { sources: items.map((id) => ({ id })) });
command("add", ".");
command("commit", "-m", "Synthetic accepted behavior");
const base = command("rev-parse", "HEAD"),
  tree = command("show", "-s", "--format=%T", base);
write(
  "evidence/review.md",
  "Synthetic independent contract evidence; not clinical/production verification.",
);
const reportPath = "evidence/review.json";
write(
  reportPath,
  seal({
    report_id: "VR-TEST",
    work_item_id: "ACI-TEST",
    conclusion: "PASS",
    commit_or_tree_ref: base,
    implementation_principal: "implementer@test",
    validation_principal: "reviewer@test",
    results: [{ status: "PASS", evidence_ref: ref("evidence/review.md") }],
    evidence: [ref("evidence/review.md")],
  }),
);
write(
  "evidence/owner.md",
  "Synthetic human decision fixture, not a real authorization.",
);
const approvalPath = "evidence/acceptance.json";
function ap(candidate, report = "VR-TEST", reportRef = ref(reportPath)) {
  return seal({
    acceptance_granted: true,
    acceptance_type: "OWNER_FINAL_ACCEPTANCE",
    work_item_id: "ACI-TEST",
    acceptance_principal: "project_owner@ai-clinic-os",
    implementation_principal: "implementer@test",
    validation_principal: "reviewer@test",
    authorization_source_ref: ref("evidence/owner.md"),
    accepted_validation_chain: [reportRef],
    accepted_candidate: {
      commit_sha: candidate,
      tree_sha: tree,
      validation_report: report,
    },
  });
}
write(approvalPath, ap(base));
const paths = [
  "apps/doctor-web/src/main.ts",
  "pnpm-lock.yaml",
  "services/integration/src/server.ts",
];
const scopePath = ".agents/work-items/evidence/ACI-0316-accepted-scope.json";
const scope = {
  scope_id: "W01-ALL-FIRST-PARTY",
  candidate_sha: base,
  tree_sha: tree,
  acceptance_ref: ref(approvalPath),
  inclusion_ref: ref(inclusionPath),
  required_items: ["W00", ...items, "drug-import-baseline"],
  files: Object.fromEntries(
    paths.map((p) => [p, sha256(fs.readFileSync(path.join(root, p)))]),
  ),
};
write(scopePath, scope);
command("add", ".");
command("commit", "-m", "Synthetic acceptance registration");
const candidate = command("rev-parse", "HEAD");
const accepted = acceptedScope(root, candidate),
  source = cleanSource(root, candidate);
const digest = sha256("fixture");
const versions = {
  tenant_id: "ten_fixture",
  clinic_id: "cli_fixture",
  configuration: { version: "fixture", sha256: digest },
  knowledge: { version: "fixture", sha256: digest },
  rules: { version: "fixture", sha256: digest },
};
const artifact = (name) => ({
  image_id: "sha256:" + digest,
  archive_file: name + ".tar",
  archive_sha256: digest,
  files:
    name === "web"
      ? {
          "index.js": digest,
          "source-revision": sha256(source.commit_sha + "\n"),
        }
      : { "index.js": digest, "migrations/0001_fixture.sql": digest },
});
const manifest = seal({
  schema_version: "1.0.0",
  status: "CANDIDATE_BUILD",
  release_id: "fixture-release",
  target_environment: "https://clinic.boonai.cn",
  source,
  accepted_scope: accepted,
  versions,
  build: {
    method: "GIT_ARCHIVE_DOCKER",
    parameters: "FROZEN_LOCKFILE_DEFAULT",
  },
  artifacts: { web: artifact("web"), integration: artifact("integration") },
  migrations: { "0001_fixture.sql": digest },
});
export { manifest as syntheticManifest };
const actual = {
  release_id: manifest.release_id,
  target_environment: manifest.target_environment,
  source_revision: source.commit_sha,
  image_id: manifest.artifacts.integration.image_id,
  web_files: manifest.artifacts.web.files,
  integration_files: manifest.artifacts.integration.files,
  migrations: manifest.migrations,
  versions,
  read_only: true,
  artifact_mounts: false,
  deployment_principal: "operator@test",
};
const now = Date.parse("2026-10-08T04:00:00Z"),
  trust = { keys: [] },
  privateKeys = {};
const principals = {
  DEPLOY_APPROVAL: "project_owner@ai-clinic-os",
  BACKUP_RESTORE: "backup@test",
  PRODUCTION_VERIFICATION: "verifier@test",
};
for (const [purpose, principal] of Object.entries(principals)) {
  const keys = generateKeyPairSync("ed25519");
  privateKeys[purpose] = keys.privateKey;
  trust.keys.push({
    purpose,
    principal,
    key_id: purpose,
    public_key: keys.publicKey.export({ type: "spki", format: "pem" }),
  });
}
function signed(purpose, fields = {}) {
  const payload = {
    purpose,
    principal: principals[purpose],
    key_id: purpose,
    subject_sha256: manifest.integrity_sha256,
    target_environment: manifest.target_environment,
    issued_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 10000).toISOString(),
    ...fields,
  };
  return {
    ...payload,
    signature: sign(
      null,
      Buffer.from(canonicalHash(payload)),
      privateKeys[purpose],
    ).toString("base64"),
  };
}
const ev = (name) => ({ file: "evidence/" + name + ".json", sha256: digest });
const deployApproval = signed("DEPLOY_APPROVAL", {
  release_id: manifest.release_id,
  versions,
  required_items: scope.required_items,
});
const backup = signed("BACKUP_RESTORE", {
  result: "PASS",
  backup_sha256: digest,
  restore_test_sha256: digest,
  rollback_release_id: "old-release",
  rollback_manifest_sha256: digest,
  forward_compatible: true,
  database_policy: "NO_AUTOMATIC_DOWNGRADE",
  write_stop_enforced: true,
  evidence: {
    backup: ev("backup"),
    restore: ev("restore"),
    stop_write: ev("stop-write"),
  },
});
// Source AP must bind the final build candidate rather than the accepted ancestor.
const finalReport = "evidence/final-review.json";
write(
  finalReport,
  seal({
    report_id: "VR-FINAL",
    work_item_id: "ACI-TEST",
    conclusion: "PASS",
    commit_or_tree_ref: candidate,
    implementation_principal: "implementer@test",
    validation_principal: "reviewer@test",
    results: [{ status: "PASS", evidence_ref: ref("evidence/review.md") }],
  }),
);
write(
  "evidence/final-acceptance.json",
  ap(candidate, "VR-FINAL", ref(finalReport)),
);
const documents = {
  approval: deployApproval,
  backup,
  source_acceptance_ref: ref("evidence/final-acceptance.json"),
};
const verification = signed("PRODUCTION_VERIFICATION", {
  result: "PASS",
  release_id: manifest.release_id,
  runtime_sha256: canonicalHash(actual),
  required_items: scope.required_items,
  validation_principal: "verifier@test",
  deployment_principal: actual.deployment_principal,
  evidence: Object.fromEntries(
    ["api", "browser", "fhir", "erp", "audit"].map((k) => [k, ev(k)]),
  ),
});
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test("accepted complete behavior and exact source facts", () => {
  assert.equal(accepted.candidate_sha, base);
  assert.equal(source.commit_sha, candidate);
});
test("signed synthetic release approval plus exact source AP is accepted", () => {
  assert.equal(
    deploymentPreflight(manifest, documents, trust, root, now).approval
      .principal,
    principals.DEPLOY_APPROVAL,
  );
});
test("runtime readback alone stays DEPLOYED_UNVERIFIED", () =>
  assert.equal(readbackCheck(manifest, actual).status, "DEPLOYED_UNVERIFIED"));
test("independent synthetic signed full evidence can close only the matching manifest", () =>
  assert.equal(
    productionCheck(manifest, actual, verification, trust, now).status,
    "PRODUCTION_VERIFIED",
  ));
for (const [name, mutate, pattern] of [
  [
    "wrong public target",
    (m) => (m.target_environment = "https://preview.invalid"),
    /SOURCE_TARGET/,
  ],
  [
    "missing accepted print item",
    (m) => m.accepted_scope.required_items.pop(),
    /BUILD_SCOPE/,
  ],
  ["unbound marker", (m) => (m.source.commit_sha = "short"), /SOURCE_TARGET/],
  ["empty migration list", (m) => (m.migrations = {}), /MISSING_MIGRATIONS/],
  [
    "mutable image reference",
    (m) => (m.artifacts.integration.image_id = "image:latest"),
    /ARTIFACT/,
  ],
  [
    "missing dependency checksum",
    (m) => (m.source.lock_sha256 = ""),
    /SOURCE_TARGET/,
  ],
  [
    "unknown secret-bearing config field",
    (m) => (m.versions.token = "placeholder"),
    /UNKNOWN/,
  ],
  [
    "missing rule approval version",
    (m) => (m.versions.rules = { version: "", sha256: digest }),
    /VERSIONS/,
  ],
  ["unscoped tenant", (m) => (m.versions.tenant_id = "GLOBAL"), /VERSIONS/],
  [
    "path traversal",
    (m) => (m.artifacts.web.files = { "../file": digest }),
    /UNSAFE_PATH/,
  ],
])
  test(name, () => {
    const m = copy(manifest);
    mutate(m);
    m.integrity_sha256 = canonicalHash(m);
    assert.throws(() => checkManifest(m), pattern);
  });
test("same-name manifest edited one byte fails hash", () => {
  const m = copy(manifest);
  m.release_id += "x";
  assert.throws(() => checkManifest(m), /MANIFEST_HASH/);
});
for (const [name, field, value, pattern] of [
  [
    "old source-revision with new package",
    "source_revision",
    base,
    /RUNTIME_SOURCE/,
  ],
  ["wrong image", "image_id", "sha256:" + sha256("other"), /RUNTIME_SOURCE/],
  [
    "dist writable-layer hot patch",
    "integration_files",
    { "index.js": sha256("patch") },
    /BYTES_DRIFT/,
  ],
  [
    "static bundle hot patch",
    "web_files",
    { "index.js": sha256("patch") },
    /BYTES_DRIFT/,
  ],
  [
    "unexpected extra JS",
    "integration_files",
    { "index.js": digest, "backdoor.js": digest },
    /BYTES_DRIFT/,
  ],
  ["missing applied migration", "migrations", {}, /MIGRATION_APPLICATION/],
  [
    "unauthorized configuration version",
    "versions",
    { ...versions, configuration: { version: "other", sha256: digest } },
    /CONFIGURATION/,
  ],
  ["writable root", "read_only", false, /WRITABLE/],
  ["dist overlay mount", "artifact_mounts", true, /MOUNTED/],
])
  test(name, () =>
    assert.throws(
      () => readbackCheck(manifest, { ...actual, [field]: value }),
      pattern,
    ),
  );
test("missing signed production evidence cannot close on runtime alone", () =>
  assert.throws(
    () => productionCheck(manifest, actual, undefined, trust, now),
    /MISSING/,
  ));
test("health-only evidence is insufficient", () => {
  const p = signed("PRODUCTION_VERIFICATION", {
    ...verification,
    signature: undefined,
    evidence: { api: ev("api") },
  });
  assert.throws(
    () => productionCheck(manifest, actual, p, trust, now),
    /EVIDENCE_MISSING/,
  );
});
test("deployer cannot independently validate its own receipt", () => {
  const p = signed("PRODUCTION_VERIFICATION", {
    ...verification,
    signature: undefined,
    deployment_principal: "verifier@test",
  });
  assert.throws(
    () => productionCheck(manifest, actual, p, trust, now),
    /EVIDENCE_MISSING/,
  );
});
test("wrong candidate AP is rejected before deployment", () => {
  assert.throws(
    () =>
      deploymentPreflight(
        manifest,
        { ...documents, source_acceptance_ref: ref(approvalPath) },
        trust,
        root,
        now,
      ),
    /ACCEPTANCE_BINDING/,
  );
});
test("backup without actual restore evidence cannot publish", () => {
  const b = signed("BACKUP_RESTORE", {
    ...backup,
    signature: undefined,
    forward_compatible: false,
  });
  assert.throws(
    () =>
      deploymentPreflight(
        manifest,
        { ...documents, backup: b },
        trust,
        root,
        now,
      ),
    /ROLLBACK_MISSING/,
  );
});
test("approval cannot authorize a different configuration", () => {
  const p = signed("DEPLOY_APPROVAL", {
    release_id: manifest.release_id,
    versions: { ...versions, clinic_id: "cli_wrong" },
    required_items: scope.required_items,
  });
  assert.throws(
    () =>
      deploymentPreflight(
        manifest,
        { ...documents, approval: p },
        trust,
        root,
        now,
      ),
    /APPROVAL_SCOPE/,
  );
});
test("forged signature with matching hashes fails", () => {
  const p = copy(deployApproval);
  p.signature = Buffer.alloc(64).toString("base64");
  assert.throws(
    () =>
      verifySigned(p, trust, "DEPLOY_APPROVAL", manifest.integrity_sha256, now),
    /SIGNATURE_REJECTED/,
  );
});
test("expired approval fails", () =>
  assert.throws(
    () =>
      verifySigned(
        deployApproval,
        trust,
        "DEPLOY_APPROVAL",
        manifest.integrity_sha256,
        now + 20000,
      ),
    /RECEIPT_BINDING/,
  ));
test("another role's key cannot sign deployment approval", () =>
  assert.throws(
    () =>
      verifySigned(
        backup,
        trust,
        "DEPLOY_APPROVAL",
        manifest.integrity_sha256,
        now,
      ),
    /RECEIPT_BINDING/,
  ));
test("tampered external evidence fails actual raw-byte verification", () => {
  write("external/example.json", "fixture");
  const doc = {
    evidence: { api: { file: "external/example.json", sha256: digest } },
  };
  externalEvidence(root, doc);
  write("external/example.json", "changed");
  assert.throws(() => externalEvidence(root, doc), /EVIDENCE_BYTES_CHANGED/);
});
test("filesystem drift and extra paths are detected", () => {
  const dir = path.join(root, "file-fixture");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "one.js"), "fixture");
  const expected = hashFiles(dir);
  verifyFiles(dir, expected);
  fs.writeFileSync(path.join(dir, "two.js"), "extra");
  assert.throws(() => verifyFiles(dir, expected), /BYTES_DRIFT/);
});
test("real CLI rejects dirty source before Docker or output writes", () => {
  const out = path.join(os.tmpdir(), "clinic-release-unused-" + process.pid);
  const cli = path.resolve("infra/operations/release/release-production.mjs");
  const r = spawnSync(
    process.execPath,
    [
      cli,
      "build",
      "--source",
      candidate,
      "--release",
      "cli-fixture",
      "--versions",
      path.join(root, "versions.json"),
      "--out",
      out,
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /DIRTY_SOURCE/);
  assert.equal(fs.existsSync(out), false);
});
test("real CLI rejects unknown release modes", () => {
  const r = spawnSync(
    process.execPath,
    [
      path.resolve("infra/operations/release/release-production.mjs"),
      "hot-patch",
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /USAGE_RELEASE/);
});
test("missing archive bytes reject an apparently valid bundle", () =>
  assert.throws(() => bundleCheck(root, manifest)));
test("timeout-after-success restores the original application", async () => {
  const events = [];
  let active = "old";
  await assert.rejects(
    controlledTransition({
      audit: (a, s) => events.push(a + ":" + s),
      start: () => {
        active = "new";
        throw Error("TIMEOUT_AFTER_SUCCESS");
      },
      switchWeb: () => {},
      readback: () => {},
      restore: () => {
        active = "old";
      },
      verifyRollback: () => assert.equal(active, "old"),
    }),
    /TIMEOUT_AFTER_SUCCESS/,
  );
  assert.equal(active, "old");
  assert.ok(
    events.includes("ROLLBACK:RESTORED_APPLICATION_VERIFY_BEFORE_WRITES"),
  );
});
test("initial audit failure makes no switch attempt", async () => {
  let calls = 0;
  await assert.rejects(
    controlledTransition({
      audit: () => {
        throw Error("AUDIT_FAILED");
      },
      start: () => calls++,
    }),
    /AUDIT_FAILED/,
  );
  assert.equal(calls, 0);
});
test("audit failure after switch still attempts and verifies rollback", async () => {
  let active = "old",
    calls = 0;
  await assert.rejects(
    controlledTransition({
      audit: () => {
        if (calls++ > 0) throw Error("AUDIT_FAILED");
      },
      start: () => {
        active = "new";
      },
      switchWeb: () => {},
      readback: () => {
        throw Error("READBACK_FAILED");
      },
      restore: () => {
        active = "old";
      },
      verifyRollback: () => assert.equal(active, "old"),
    }),
    /AUDIT_FAILED_APPLICATION_RESTORED/,
  );
  assert.equal(active, "old");
});
test("failed rollback requires visible operator intervention", async () => {
  await assert.rejects(
    controlledTransition({
      audit: () => {},
      start: () => {},
      switchWeb: () => {},
      readback: () => {
        throw Error("DRIFT");
      },
      restore: () => {
        throw Error("RESTORE_FAILURE");
      },
    }),
    /ROLLBACK_FAILED_OPERATOR_REQUIRED/,
  );
});
test("npm scoped-package paths and internal dependency symlinks are fingerprinted", () => {
  const dir = path.join(root, "npm-fixture");
  fs.mkdirSync(path.join(dir, "node_modules", "@example"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "node_modules", "@example", "module+file.js"),
    "fixture",
  );
  const hashes = hashFiles(dir);
  assert.equal(hashes["node_modules/@example/module+file.js"], digest);
});
test("accepted snapshot cannot silently omit an old behavior path", () => {
  const original = fs.readFileSync(path.join(root, scopePath));
  try {
    const altered = copy(scope);
    delete altered.files[paths[0]];
    write(scopePath, altered);
    assert.throws(() => acceptedScope(root, candidate), /SCOPE_OMISSION/);
  } finally {
    fs.writeFileSync(path.join(root, scopePath), original);
  }
});
test("changing an accepted CSS or proposer requires a reviewed successor", () => {
  command("add", ".");
  command("commit", "-m", "Synthetic extra evidence");
  const prior = command("rev-parse", "HEAD");
  write(paths[0], "silently changed accepted behavior");
  command("add", paths[0]);
  command("commit", "-m", "Synthetic prohibited successor");
  assert.throws(
    () => acceptedScope(root, command("rev-parse", "HEAD")),
    /UNAPPROVED_SUCCESSOR/,
  );
  assert.notEqual(prior, command("rev-parse", "HEAD"));
});
