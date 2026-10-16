import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  compareFiles,
  validateEvidence,
  groups,
  parseArgs,
  testOutputPath,
  localEnvironment,
  controlled,
} from "./overall-test-version.mjs";
import { sha256 } from "./release-gate.mjs";

test("source inclusion covers root test/build settings and tooling as well as applications", () => {
  for (const p of [
    "apps/a.ts",
    "services/a.ts",
    "packages/a.ts",
    "infra/a.yml",
    "testing/a.ts",
    "scripts/a.ps1",
    "tools/knowledge-ingestion/a.py",
    ".github/workflows/a.yml",
    ".agents/scripts/a.mjs",
    ".agents/schemas/a.json",
    "tsconfig.base.json",
    "pnpm-workspace.yaml",
    "eslint.config.mjs",
    "vitest.config.ts",
    ".npmrc",
    ".env.example",
  ])
    assert.equal(controlled(p), true, p);
  assert.equal(controlled(".agents/work-items/ACI-0412.json"), false);
});

test("local runner uses only D runtime output and all eleven scoped cache paths", () => {
  const root = "E:/Clinic-Work/candidates/test";
  assert.equal(
    testOutputPath(root, "D:/Temp/ai-clinic-os-tests/overall/new-run"),
    "D:\\Temp\\ai-clinic-os-tests\\overall\\new-run",
  );
  for (const output of [
    "C:/Temp/new-run",
    "E:/Clinic-Work/candidates/test/logs",
    "D:/Temp/other",
    "D:/Temp/ai-clinic-os-tests/overall/../escape",
    "D:/Temp/ai-clinic-os-tests/overall",
    "relative",
  ])
    assert.throws(() => testOutputPath(root, output));
  const inherited = {
    TEMP: "C:/Temp",
    tmp: "C:/Temp",
    TMPDIR: "C:/Temp",
    npm_config_cache: "C:/cache",
    database_url: "synthetic-secret",
    API_KEY: "synthetic-secret",
    CLOUD_E2E: "true",
    PATH: "unchanged",
  };
  const env = localEnvironment(inherited);
  for (const key of [
    "TEMP",
    "TMP",
    "TMPDIR",
    "XDG_CACHE_HOME",
    "COREPACK_HOME",
    "npm_config_cache",
    "PLAYWRIGHT_BROWSERS_PATH",
    "PIP_CACHE_DIR",
    "UV_CACHE_DIR",
    "NODE_COMPILE_CACHE",
    "PYTHONPYCACHEPREFIX",
  ])
    assert.ok(env[key].startsWith("D:/Temp/ai-clinic-os-tests/"));
  for (const key of ["tmp", "database_url", "API_KEY", "CLOUD_E2E"])
    assert.equal(env[key], undefined);
  assert.equal(env.PATH, "unchanged");
  assert.equal(env.COREPACK_ENABLE_NETWORK, "0");
  assert.equal(inherited.TEMP, "C:/Temp");
});

test("runner requires an exact source and unambiguous arguments before any command", () => {
  const source = "a".repeat(40),
    valid = ["--source", source];
  assert.equal(parseArgs([...valid, "--check", "--plan"])["--source"], source);
  assert.equal(
    parseArgs([...valid, "--run", "local", "--output", "D:/Temp/new-log"])[
      "--run"
    ],
    "local",
  );
  for (const args of [
    [],
    ["--source", "HEAD"],
    [...valid, "--source", source],
    [...valid, "--unknown"],
    [...valid, "--receipt"],
    [...valid, "--run", "local"],
    [...valid, "--output", "D:/Temp/new-log"],
    [
      ...valid,
      "--run",
      "local",
      "--output",
      "D:/Temp/new-log",
      "--receipt",
      "fake.json",
    ],
  ])
    assert.throws(() => parseArgs(args));
});

test("accepted files are preserved and only exact declared successors are allowed", () => {
  assert.doesNotThrow(() =>
    compareFiles(
      { a: "old", b: "same" },
      { a: "new", b: "same", c: "extra" },
      { a: "new", c: "extra" },
    ),
  );
  for (const current of [
    { b: "same" },
    { a: "wrong", b: "same" },
    { a: "old", b: "same", c: "unknown" },
  ])
    assert.throws(() => compareFiles({ a: "old", b: "same" }, current, {}));
  assert.throws(() =>
    compareFiles({ a: "old" }, { a: "old" }, { missing: "hash" }),
  );
});
test("all required real boundary groups, zero skips and raw evidence are mandatory", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aci0412-evidence-")),
    file = path.join(root, "synthetic.txt");
  fs.writeFileSync(file, "SYNTHETIC_GATE_FIXTURE_ONLY");
  const source = "a".repeat(40),
    plan = {
      groups: groups.map((id) => ({
        id,
        commands: ["synthetic"],
        prerequisites: ["synthetic"],
      })),
    };
  const receipt = {
    source,
    groups: groups.map((id, i) => ({
      id,
      status: "PASS",
      executed: 1,
      skipped: 0,
      plan_sha256: sha256(Buffer.from(JSON.stringify(plan.groups[i]))),
      evidence: [{ path: file, sha256: sha256(fs.readFileSync(file)) }],
    })),
  };
  assert.equal(
    validateEvidence(root, source, receipt, plan).release_authorized,
    false,
  );
  for (const change of [
    (r) => r.groups.pop(),
    (r) => (r.groups[1] = r.groups[0]),
    (r) => (r.source = "b".repeat(40)),
    (r) => (r.groups[0].skipped = 1),
    (r) => (r.groups[0].executed = 0),
    (r) => (r.groups[0].status = "NOT_RUN"),
    (r) => (r.groups[0].evidence[0].sha256 = "0".repeat(64)),
    (r) => (r.groups[0].plan_sha256 = "0".repeat(64)),
  ]) {
    const copy = structuredClone(receipt);
    change(copy);
    assert.throws(() => validateEvidence(root, source, copy, plan));
  }
  for (const count of ["1", 0.5, Infinity, NaN, -1]) {
    const copy = structuredClone(receipt);
    copy.groups[0].executed = count;
    assert.throws(() => validateEvidence(root, source, copy, plan));
  }
});
