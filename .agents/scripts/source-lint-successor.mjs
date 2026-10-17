import fs from "node:fs";
import { canonicalHash } from "./request-fulfillment.mjs";
import { git, readRef, requireGate, sha256 } from "./release-gate.mjs";

export const preservedSource = "2a180e8a565bfd0554a228afcf62b81bed4cfff1";
export const custodyPaths = [
  ".agents/work-items/evidence/ACI-0405/collect-item-query-control.mjs",
  ".agents/work-items/evidence/ACI-0406/collect-reservation-schema.mjs",
  ".agents/work-items/evidence/ACI-0407/collect-reservation-references.mjs",
  ".agents/work-items/evidence/ACI-0411/runtime/native-inventory-transport.mjs",
];
const reportPath =
  ".agents/work-items/evidence/ACI-0412/inherited-lint-blockers.json";
const originalPath =
  ".agents/work-items/evidence/ACI-0340-frozen-lint-baseline.json";
const authorizationPath =
  ".agents/work-items/evidence/ACI-0413/owner-authorization.md";
const authorizationHash =
  "a4be85be9be1ce56a9a7c86fbdc5af10b54b1d67fa15591147ac19197c236892";

// This is a technical custody successor, never acceptance of preservedSource.
// The old baseline, old tests, ESLint configuration and full scan remain intact.
export function composeLintCustody(original, rows) {
  requireGate(
    Array.isArray(rows) && rows.length === custodyPaths.length,
    "LINT_CUSTODY_FILES",
  );
  requireGate(
    JSON.stringify(rows.map((r) => r.path).sort()) ===
      JSON.stringify([...custodyPaths].sort()),
    "LINT_CUSTODY_EXACT_PATHS",
  );
  requireGate(
    rows.reduce((count, row) => count + row.diagnostics.length, 0) === 7,
    "LINT_CUSTODY_DIAGNOSTIC_COUNT",
  );
  const combined = {
    ...original,
    files: [
      ...original.files,
      ...rows.map((row) => ({
        path: row.path,
        sha256: row.working_raw_sha256,
        diagnostics: row.diagnostics,
      })),
    ],
  };
  combined.integrity_sha256 = canonicalHash(combined);
  return combined;
}

export function validateCustodyManifest(manifest) {
  requireGate(
    JSON.stringify(Object.keys(manifest).sort()) ===
      JSON.stringify(
        [
          "schema_version",
          "work_item_id",
          "purpose",
          "preserved_source",
          "predecessor_report_sha256",
          "original_baseline_sha256",
          "authorization_ref",
          "integrity_sha256",
        ].sort(),
      ),
    "LINT_CUSTODY_FIELDS",
  );
  requireGate(
    manifest.schema_version === "1.0.0" &&
      manifest.work_item_id === "ACI-0413" &&
      manifest.purpose === "TECHNICAL_CUSTODY_ONLY_NOT_SOURCE_ACCEPTANCE" &&
      manifest.preserved_source === preservedSource &&
      canonicalHash(manifest) === manifest.integrity_sha256,
    "LINT_CUSTODY_BINDING",
  );
  requireGate(
    manifest.authorization_ref?.uri === "repo://" + authorizationPath &&
      manifest.authorization_ref.integrity_sha256 === authorizationHash,
    "LINT_CUSTODY_AUTHORIZATION",
  );
}

// Only the Git transport is injectable for small filesystem fixtures. The CLI
// always uses the real transport; authorization still uses the real readRef.
export function loadLintCustody(root, originalBytes, readGit = git) {
  const manifest = JSON.parse(
    fs.readFileSync(
      root + "/.agents/work-items/evidence/ACI-0413/lint-custody.json",
    ),
  );
  validateCustodyManifest(manifest);
  readRef(root, manifest.authorization_ref);
  const baselineBytes = readGit(
    root,
    "show",
    preservedSource + ":" + originalPath,
  );
  requireGate(
    sha256(baselineBytes) === manifest.original_baseline_sha256 &&
      sha256(originalBytes) === manifest.original_baseline_sha256,
    "LINT_CUSTODY_OLD_BASELINE_CHANGED",
  );
  const reportBytes = readGit(root, "show", preservedSource + ":" + reportPath);
  requireGate(
    sha256(reportBytes) === manifest.predecessor_report_sha256,
    "LINT_CUSTODY_REPORT_CHANGED",
  );
  for (const p of ["eslint.config.mjs", "pnpm-lock.yaml"])
    requireGate(
      sha256(fs.readFileSync(root + "/" + p)) ===
        sha256(readGit(root, "show", preservedSource + ":" + p)),
      "LINT_CUSTODY_RULE_OR_LOCK_CHANGED",
    );
  const rows = JSON.parse(reportBytes).rows;
  const effective = composeLintCustody(JSON.parse(originalBytes), rows);
  for (const row of rows)
    requireGate(
      sha256(readGit(root, "show", preservedSource + ":" + row.path)) ===
        row.working_raw_sha256,
      "LINT_CUSTODY_SOURCE_BYTES",
    );
  return { effective, preservedPaths: new Set(custodyPaths) };
}
