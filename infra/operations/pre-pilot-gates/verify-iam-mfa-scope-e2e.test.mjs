import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyFieldDocumentation } from "./verify-iam-mfa-scope-e2e.mjs";

test("one-line field pack cannot pass structural verification", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aci0279-fake-field-pack-"));
  try {
    mkdirSync(path.join(root, "docs"));
    writeFileSync(
      path.join(root, "docs", "26-N3-PRE-PILOT-GATES-FIELD-PACK.md"),
      "§13.1-02 MFA 越权",
    );
    assert.throws(
      () => verifyFieldDocumentation(root),
      /complete §13\.1-02 section/u,
    );
  } finally {
    assert.ok(root.startsWith(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  }
});

test("script requires an explicit evidence grade", () => {
  const script = fileURLToPath(
    new URL("./verify-iam-mfa-scope-e2e.mjs", import.meta.url),
  );
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Usage: --self-test \| --local-http-contract/u);
  assert.doesNotMatch(result.stdout, /E2E_SUITE=PASS/u);
});
