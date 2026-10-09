import path from "node:path";
import { canonicalHash } from "./request-fulfillment.mjs";
import { sha256, requireGate } from "./release-gate.mjs";

// Frozen review snapshots are evidence, not editable application source. Keep
// ESLint's complete scan; accept only identical historical bytes/diagnostics.
export function assessSourceLint(
  root,
  reports,
  baseline,
  bytes,
  acceptedBytes,
) {
  requireGate(baseline.schema_version === "1.0.0", "LINT_BASELINE_VERSION");
  requireGate(
    canonicalHash(baseline) === baseline.integrity_sha256,
    "LINT_BASELINE_HASH",
  );
  requireGate(
    /^[a-f0-9]{40}$/.test(baseline.source_sha),
    "LINT_BASELINE_SOURCE",
  );
  requireGate(
    Array.isArray(baseline.files) && baseline.files.length > 0,
    "LINT_BASELINE_FILES",
  );
  const originals = new Map();
  for (const entry of baseline.files) {
    requireGate(
      /^\.agents\/work-items\/evidence\/[A-Za-z0-9_./-]+$/.test(entry.path) &&
        !entry.path.split("/").includes(".."),
      "LINT_ARCHIVE_PATH",
    );
    requireGate(!originals.has(entry.path), "LINT_DUPLICATE_ARCHIVE");
    requireGate(/^[a-f0-9]{64}$/.test(entry.sha256), "LINT_ARCHIVE_HASH");
    requireGate(
      sha256(bytes(entry.path)) === entry.sha256 &&
        sha256(acceptedBytes(entry.path)) === entry.sha256,
      "LINT_ARCHIVE_BYTES",
    );
    requireGate(
      Array.isArray(entry.diagnostics) &&
        entry.diagnostics.length > 0 &&
        entry.diagnostics.every((m) => m.severity === 2 && !m.fatal),
      "LINT_ARCHIVE_DIAGNOSTICS",
    );
    originals.set(entry.path, entry);
  }
  requireGate(
    Array.isArray(reports) && reports.length > 0,
    "LINT_REPORT_MISSING",
  );
  const seen = new Set();
  let archived = 0;
  for (const report of reports) {
    const relative = path
      .relative(root, report.filePath)
      .replaceAll(path.sep, "/");
    requireGate(
      relative &&
        !relative.startsWith("../") &&
        !path.isAbsolute(relative) &&
        !seen.has(relative),
      "LINT_REPORT_PATH",
    );
    seen.add(relative);
    requireGate(Array.isArray(report.messages), "LINT_REPORT_SHAPE");
    const entry = originals.get(relative);
    if (entry) {
      requireGate(
        canonicalHash({ value: report.messages }) ===
          canonicalHash({ value: entry.diagnostics }) &&
          report.errorCount === entry.diagnostics.length &&
          report.warningCount === 0 &&
          !report.fatalErrorCount,
        "LINT_ARCHIVE_DRIFT",
      );
      archived += report.errorCount;
    } else {
      requireGate(
        !report.errorCount &&
          !report.warningCount &&
          !report.fatalErrorCount &&
          report.messages.length === 0,
        "LINT_NEW_DIAGNOSTIC:" + relative,
      );
    }
  }
  requireGate(
    [...originals.keys()].every((p) => seen.has(p)),
    "LINT_ARCHIVE_NOT_SCANNED",
  );
  return {
    active_files: seen.size - originals.size,
    frozen_files: originals.size,
    historical_diagnostics: archived,
  };
}
