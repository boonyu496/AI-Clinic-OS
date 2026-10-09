import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { assessSourceLint } from "./source-lint.mjs";
import { canonicalHash } from "./request-fulfillment.mjs";
import { sha256 } from "./release-gate.mjs";

const root = path.resolve("source-lint-test-root");
const file = ".agents/work-items/evidence/ACI-0001/snapshot.cjs";
const content = Buffer.from("const original = require('fs');\n");
const diagnostic = {
  ruleId: "example",
  severity: 2,
  line: 1,
  column: 1,
  message: "Frozen diagnostic",
};
function fixture() {
  const baseline = {
    schema_version: "1.0.0",
    source_sha: "a".repeat(40),
    files: [{ path: file, sha256: sha256(content), diagnostics: [diagnostic] }],
  };
  baseline.integrity_sha256 = canonicalHash(baseline);
  return {
    baseline,
    reports: [
      {
        filePath: path.join(root, file),
        errorCount: 1,
        warningCount: 0,
        messages: [diagnostic],
      },
      {
        filePath: path.join(root, "services/source.ts"),
        errorCount: 0,
        warningCount: 0,
        messages: [],
      },
    ],
  };
}
const run = (f, current = () => content, accepted = () => content) =>
  assessSourceLint(root, f.reports, f.baseline, current, accepted);
test("identical frozen evidence diagnostics coexist with error-free active sources", () => {
  assert.deepEqual(run(fixture()), {
    active_files: 1,
    frozen_files: 1,
    historical_diagnostics: 1,
  });
});
for (const [name, mutate, error] of [
  [
    "new active error",
    (f) => {
      f.reports[1].messages = [diagnostic];
      f.reports[1].errorCount = 1;
    },
    /LINT_NEW_DIAGNOSTIC/,
  ],
  [
    "new evidence error",
    (f) => {
      f.reports[1].filePath = path.join(
        root,
        ".agents/work-items/evidence/new.mjs",
      );
      f.reports[1].messages = [diagnostic];
    },
    /LINT_NEW_DIAGNOSTIC/,
  ],
  [
    "changed historical diagnostic",
    (f) => {
      f.reports[0].messages = [{ ...diagnostic, line: 2 }];
    },
    /LINT_ARCHIVE_DRIFT/,
  ],
  [
    "missing historical scan",
    (f) => {
      f.reports.shift();
    },
    /LINT_ARCHIVE_NOT_SCANNED/,
  ],
  [
    "fatal parser error",
    (f) => {
      f.reports[0].fatalErrorCount = 1;
    },
    /LINT_ARCHIVE_DRIFT/,
  ],
  [
    "duplicate report",
    (f) => {
      f.reports.push(f.reports[0]);
    },
    /LINT_REPORT_PATH/,
  ],
  [
    "baseline hash tampering",
    (f) => {
      f.baseline.source_sha = "b".repeat(40);
    },
    /LINT_BASELINE_HASH/,
  ],
]) {
  test("rejects " + name, () => {
    const f = fixture();
    mutate(f);
    assert.throws(() => run(f), error);
  });
}
test("rejects modified archive bytes", () =>
  assert.throws(
    () => run(fixture(), () => Buffer.from("changed")),
    /LINT_ARCHIVE_BYTES/,
  ));
test("rejects archive bytes not present in accepted source", () =>
  assert.throws(
    () =>
      run(
        fixture(),
        () => content,
        () => Buffer.from("changed"),
      ),
    /LINT_ARCHIVE_BYTES/,
  ));
test("rejects a resealed baseline attempting to exempt an active source", () => {
  const f = fixture();
  f.baseline.files[0].path = "services/source.ts";
  f.baseline.integrity_sha256 = canonicalHash(f.baseline);
  assert.throws(() => run(f), /LINT_ARCHIVE_PATH/);
});
