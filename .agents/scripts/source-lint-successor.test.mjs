import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import {
  composeLintCustody,
  custodyPaths,
  loadLintCustody,
  preservedSource,
  validateCustodyManifest,
} from "./source-lint-successor.mjs";
import fs from "node:fs";
import { assessSourceLint } from "./source-lint.mjs";
import { canonicalHash } from "./request-fulfillment.mjs";
import { git, sha256 } from "./release-gate.mjs";
import { fileURLToPath } from "node:url";

const root = path.resolve("synthetic-lint-custody-root");
const bytes = Buffer.from("SYNTHETIC_FROZEN_SOURCE_ONLY\n");
const diagnostic = {
  ruleId: "example",
  severity: 2,
  line: 1,
  column: 1,
  message: "synthetic diagnostic",
};
test("only the actual scoped technical manifest is recognized; resealing does not expand authorization", () => {
  const original = JSON.parse(
    fs.readFileSync(
      new URL(
        "../work-items/evidence/ACI-0413/lint-custody.json",
        import.meta.url,
      ),
    ),
  );
  assert.doesNotThrow(() => validateCustodyManifest(original));
  for (const change of [
    (m) => (m.schema_version = "2.0.0"),
    (m) => (m.work_item_id = "ACI-0000"),
    (m) => (m.purpose = "ACCEPTED_SOURCE"),
    (m) => (m.preserved_source = "a".repeat(40)),
    (m) => (m.extra = "anything"),
    (m) => delete m.authorization_ref,
    (m) => (m.authorization_ref.uri = "repo://other.md"),
    (m) => (m.authorization_ref.integrity_sha256 = "0".repeat(64)),
  ]) {
    const copy = structuredClone(original);
    change(copy);
    copy.integrity_sha256 = canonicalHash(copy);
    assert.throws(() => validateCustodyManifest(copy));
  }
  const copy = structuredClone(original);
  copy.integrity_sha256 = "0".repeat(64);
  assert.throws(() => validateCustodyManifest(copy));
});
function fixture() {
  const original = {
    schema_version: "1.0.0",
    source_sha: "a".repeat(40),
    files: [
      {
        path: ".agents/work-items/evidence/ACI-0001/old.cjs",
        sha256: sha256(bytes),
        diagnostics: [diagnostic],
      },
    ],
  };
  original.integrity_sha256 = canonicalHash(original);
  const rows = custodyPaths.map((p, i) => ({
    path: p,
    working_raw_sha256: sha256(bytes),
    diagnostics: Array.from({ length: i === 3 ? 1 : 2 }, () => ({
      ...diagnostic,
    })),
  }));
  const effective = composeLintCustody(original, rows);
  const reports = effective.files.map((f) => ({
    filePath: path.join(root, f.path),
    messages: f.diagnostics,
    errorCount: f.diagnostics.length,
    warningCount: 0,
    fatalErrorCount: 0,
  }));
  reports.push({
    filePath: path.join(root, "services/active.ts"),
    messages: [],
    errorCount: 0,
    warningCount: 0,
    fatalErrorCount: 0,
  });
  return { original, rows, effective, reports };
}
const run = (f, current = () => bytes, preserved = () => bytes) =>
  assessSourceLint(root, f.reports, f.effective, current, preserved);
test("old guard is reused, both historical cohorts are fully scanned and active code has zero diagnostics", () => {
  const f = fixture(),
    before = JSON.stringify(f.original);
  assert.equal(run(f).historical_diagnostics, 8);
  assert.equal(run(f).active_files, 1);
  assert.equal(JSON.stringify(f.original), before);
  assert.throws(
    () =>
      assessSourceLint(
        root,
        f.reports,
        f.original,
        () => bytes,
        () => bytes,
      ),
    /LINT_NEW_DIAGNOSTIC/,
  );
});
for (const [name, change] of [
  ["missing scan", (f) => f.reports.splice(1, 1)],
  [
    "new active error",
    (f) => {
      f.reports.at(-1).messages = [diagnostic];
      f.reports.at(-1).errorCount = 1;
    },
  ],
  [
    "new evidence error",
    (f) => {
      f.reports.at(-1).filePath = path.join(
        root,
        ".agents/work-items/evidence/new.mjs",
      );
      f.reports.at(-1).messages = [diagnostic];
    },
  ],
  [
    "diagnostic location drift",
    (f) => {
      f.reports[1] = {
        ...f.reports[1],
        messages: [{ ...diagnostic, line: 99 }, diagnostic],
      };
    },
  ],
  [
    "diagnostic count drift",
    (f) => {
      f.reports[1] = { ...f.reports[1], messages: [diagnostic], errorCount: 1 };
    },
  ],
  [
    "new warning",
    (f) => {
      f.reports[1].warningCount = 1;
    },
  ],
  [
    "fatal error",
    (f) => {
      f.reports[1].fatalErrorCount = 1;
    },
  ],
  ["duplicate report", (f) => f.reports.push(f.reports[1])],
])
  test("rejects " + name, () => {
    const f = fixture();
    change(f);
    assert.throws(() => run(f));
  });
test("changed current or preserved bytes are rejected", () => {
  assert.throws(
    () => run(fixture(), () => Buffer.from("changed")),
    /LINT_ARCHIVE_BYTES/,
  );
  assert.throws(
    () =>
      run(
        fixture(),
        () => bytes,
        () => Buffer.from("changed"),
      ),
    /LINT_ARCHIVE_BYTES/,
  );
});
for (const bad of [
  "services/active.ts",
  "../escape.mjs",
  ".agents/work-items/evidence/new.mjs",
])
  test("rejects newly declared custody path " + bad, () => {
    const f = fixture();
    f.rows[0].path = bad;
    assert.throws(
      () => composeLintCustody(f.original, f.rows),
      /LINT_CUSTODY_EXACT_PATHS/,
    );
  });
test("missing, duplicate or extra custody entry cannot be resealed into scope", () => {
  for (const change of [
    (r) => r.pop(),
    (r) => r.push({ ...r[0] }),
    (r) => (r[1] = r[0]),
  ]) {
    const f = fixture();
    change(f.rows);
    assert.throws(() => composeLintCustody(f.original, f.rows));
  }
});

function loaderFixture(t) {
  const actualRoot = fileURLToPath(new URL("../../", import.meta.url));
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aci0413-lint-"));
  t.after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));
  const manifestPath = ".agents/work-items/evidence/ACI-0413/lint-custody.json";
  const authorization =
    ".agents/work-items/evidence/ACI-0413/owner-authorization.md";
  const baseline =
    ".agents/work-items/evidence/ACI-0340-frozen-lint-baseline.json";
  const report =
    ".agents/work-items/evidence/ACI-0412/inherited-lint-blockers.json";
  const localPaths = [
    manifestPath,
    authorization,
    "eslint.config.mjs",
    "pnpm-lock.yaml",
  ];
  for (const p of localPaths) {
    fs.mkdirSync(path.dirname(path.join(fixtureRoot, p)), { recursive: true });
    fs.copyFileSync(path.join(actualRoot, p), path.join(fixtureRoot, p));
  }
  const historical = new Map(
    [
      baseline,
      report,
      "eslint.config.mjs",
      "pnpm-lock.yaml",
      ...custodyPaths,
    ].map((p) => [p, git(actualRoot, "show", preservedSource + ":" + p)]),
  );
  const calls = [];
  const readGit = (requestedRoot, operation, object) => {
    assert.equal(requestedRoot, fixtureRoot);
    assert.equal(operation, "show");
    assert.ok(object.startsWith(preservedSource + ":"));
    const p = object.slice(preservedSource.length + 1);
    assert.ok(historical.has(p));
    calls.push(p);
    return historical.get(p);
  };
  const f = {
    fixtureRoot,
    authorization,
    baseline,
    report,
    historical,
    calls,
    readGit,
    originalBytes: historical.get(baseline),
    changeLocal: (p) => fs.appendFileSync(path.join(fixtureRoot, p), "CHANGED"),
    run: () => loadLintCustody(fixtureRoot, f.originalBytes, readGit),
  };
  return f;
}

test("loader reads real manifest and authorization files and binds all fixed Git inputs", (t) => {
  const f = loaderFixture(t);
  const result = f.run();
  assert.deepEqual([...result.preservedPaths], custodyPaths);
  assert.equal(
    result.effective.files.length,
    JSON.parse(f.originalBytes).files.length + custodyPaths.length,
  );
  assert.deepEqual(f.calls, [
    f.baseline,
    f.report,
    "eslint.config.mjs",
    "pnpm-lock.yaml",
    ...custodyPaths,
  ]);
});

for (const [name, change, code] of [
  [
    "authorization raw bytes",
    (f) => f.changeLocal(f.authorization),
    /REFERENCE_BYTES_CHANGED/,
  ],
  [
    "missing authorization",
    (f) => fs.unlinkSync(path.join(f.fixtureRoot, f.authorization)),
    /ENOENT/,
  ],
  [
    "fixed Git baseline bytes",
    (f) => f.historical.set(f.baseline, Buffer.from("changed")),
    /LINT_CUSTODY_OLD_BASELINE_CHANGED/,
  ],
  [
    "current baseline bytes",
    (f) => (f.originalBytes = Buffer.from("changed")),
    /LINT_CUSTODY_OLD_BASELINE_CHANGED/,
  ],
  [
    "fixed Git report bytes",
    (f) => f.historical.set(f.report, Buffer.from("changed")),
    /LINT_CUSTODY_REPORT_CHANGED/,
  ],
  ...["eslint.config.mjs", "pnpm-lock.yaml"].flatMap((p) => [
    [
      "current " + p,
      (f) => f.changeLocal(p),
      /LINT_CUSTODY_RULE_OR_LOCK_CHANGED/,
    ],
    [
      "fixed Git " + p,
      (f) => f.historical.set(p, Buffer.from("changed")),
      /LINT_CUSTODY_RULE_OR_LOCK_CHANGED/,
    ],
  ]),
  ...custodyPaths.map((p) => [
    "fixed Git source " + p,
    (f) => f.historical.set(p, Buffer.from("changed")),
    /LINT_CUSTODY_SOURCE_BYTES/,
  ]),
])
  test("loader rejects " + name, (t) => {
    const f = loaderFixture(t);
    change(f);
    assert.throws(f.run, code);
  });
