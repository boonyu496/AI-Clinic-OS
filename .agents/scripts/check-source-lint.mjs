import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadLintCustody, preservedSource } from "./source-lint-successor.mjs";
import { assessSourceLint } from "./source-lint.mjs";
import { checkAcceptance, git, requireGate } from "./release-gate.mjs";

try {
  const root = process.cwd();
  const baselineBytes = fs.readFileSync(
    ".agents/work-items/evidence/ACI-0340-frozen-lint-baseline.json",
    "utf8",
  );
  const baseline = JSON.parse(baselineBytes);
  checkAcceptance(root, baseline.source_acceptance_ref, baseline.source_sha);
  const { effective, preservedPaths } = loadLintCustody(
    root,
    Buffer.from(baselineBytes),
  );
  const result = spawnSync(
    process.execPath,
    [
      path.join(root, "node_modules/eslint/bin/eslint.js"),
      ".",
      "--format",
      "json",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  requireGate(
    !result.error && [0, 1].includes(result.status),
    "LINT_ENGINE_FAILED",
  );
  const summary = assessSourceLint(
    root,
    JSON.parse(result.stdout),
    effective,
    (p) => fs.readFileSync(path.join(root, p)),
    (p) =>
      git(
        root,
        "show",
        (preservedPaths.has(p) ? preservedSource : baseline.source_sha) +
          ":" +
          p,
      ),
  );
  console.log(
    "SOURCE_LINT=PASS " +
      JSON.stringify(summary) +
      " original_eslint_exit=" +
      result.status +
      " evidence=FROZEN_BYTES_AND_DIAGNOSTICS no_ignore_or_rule_changes=true successor_custody_files=4 successor_source_accepted=false",
  );
} catch (error) {
  console.error("SOURCE_LINT=FAIL " + error.message);
  process.exitCode = 1;
}
