/**
 * T-07 software-slice pin: empty-start historical import gate on top of
 * ACI-0135. Real patient/drug/stock/AR import remains withheld. D-06A is
 * not reopened.
 */
export const historicalImportPin = {
  catalogId: "clinic.p0.historical-import",
  catalogVersion: "1",
  d06aStatus: "EMPTY_START",
  toolReuse: "ACI-0135",
  ownerMinimalSet: "WITHHELD",
  autoRepair: false,
  silentOverwrite: "FORBIDDEN",
} as const;

export const historicalImportDomains = [
  "PATIENT",
  "DRUG_CATALOG",
  "STOCK_BATCH",
  "OPENING_AR",
] as const;

export type HistoricalImportDomain = (typeof historicalImportDomains)[number];

export function evaluateImportAuthorization(
  mode: "EMPTY_START_CATALOG" | "OWNER_MINIMAL_SET" | "REAL_FILE_IMPORT",
):
  | { outcome: "ALLOWED_EMPTY_START" }
  | {
      outcome: "REJECTED";
      reason: "UNAUTHORIZED_MINIMAL_SET" | "REAL_IMPORT_FORBIDDEN";
    } {
  if (mode === "EMPTY_START_CATALOG") {
    return { outcome: "ALLOWED_EMPTY_START" };
  }
  if (mode === "OWNER_MINIMAL_SET") {
    return { outcome: "REJECTED", reason: "UNAUTHORIZED_MINIMAL_SET" };
  }
  return { outcome: "REJECTED", reason: "REAL_IMPORT_FORBIDDEN" };
}

export function evaluateHistoricalDomain(input: {
  domain: HistoricalImportDomain;
  authorization: ReturnType<typeof evaluateImportAuthorization>;
}):
  | { outcome: "REJECTED"; reason: "EMPTY_START_NO_IMPORT" }
  | {
      outcome: "REJECTED";
      reason: "UNAUTHORIZED_MINIMAL_SET" | "REAL_IMPORT_FORBIDDEN";
    } {
  if (input.authorization.outcome !== "ALLOWED_EMPTY_START") {
    return input.authorization;
  }
  return { outcome: "REJECTED", reason: "EMPTY_START_NO_IMPORT" };
}

export function evaluateChecksumPlan(input: {
  fileChecksum: string;
  ledgerChecksum?: string;
}):
  | { outcome: "SKIP_MATCHED" }
  | { outcome: "APPLY_SYNTHETIC_SCHEMA_ONLY" }
  | {
      outcome: "REJECTED";
      reason: "CHECKSUM_MISMATCH";
      safeDefault: "STOP_NO_WRITE";
    } {
  if (!input.ledgerChecksum) {
    return { outcome: "APPLY_SYNTHETIC_SCHEMA_ONLY" };
  }
  if (input.fileChecksum !== input.ledgerChecksum) {
    return {
      outcome: "REJECTED",
      reason: "CHECKSUM_MISMATCH",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  return { outcome: "SKIP_MATCHED" };
}

export function evaluatePatientMatch(input: {
  candidateCount: number;
  autoMerge?: boolean;
}):
  | { outcome: "HUMAN_CONFIRMATION_REQUIRED" }
  | { outcome: "REJECTED"; reason: "AUTO_MERGE_FORBIDDEN" } {
  if (input.autoMerge) {
    return { outcome: "REJECTED", reason: "AUTO_MERGE_FORBIDDEN" };
  }
  return { outcome: "HUMAN_CONFIRMATION_REQUIRED" };
}

export function evaluateOverwrite(strategy: "LAST_WRITE_WINS" | "FAIL_CLOSED"):
  | { outcome: "FAIL_CLOSED" }
  | {
      outcome: "REJECTED";
      reason: "SILENT_OVERWRITE_FORBIDDEN";
    } {
  if (strategy === "LAST_WRITE_WINS") {
    return { outcome: "REJECTED", reason: "SILENT_OVERWRITE_FORBIDDEN" };
  }
  return { outcome: "FAIL_CLOSED" };
}

export function evaluateReconcileReport(input: {
  autoRepair: boolean;
  gaps: readonly string[];
}):
  | { outcome: "OPEN_GAP_REPORTED"; autoRepair: false; gaps: readonly string[] }
  | { outcome: "REJECTED"; reason: "AUTO_REPAIR_FORBIDDEN" } {
  if (input.autoRepair) {
    return { outcome: "REJECTED", reason: "AUTO_REPAIR_FORBIDDEN" };
  }
  return { outcome: "OPEN_GAP_REPORTED", autoRepair: false, gaps: input.gaps };
}

export function evaluatePhiCarrier(input: {
  hasPhone?: boolean;
  hasNationalId?: boolean;
  hasRealName?: boolean;
}):
  | { outcome: "SYNTHETIC_IDENTIFIERS_ONLY" }
  | { outcome: "REJECTED"; reason: "PHI_IN_REPO_FORBIDDEN" } {
  if (input.hasPhone || input.hasNationalId || input.hasRealName) {
    return { outcome: "REJECTED", reason: "PHI_IN_REPO_FORBIDDEN" };
  }
  return { outcome: "SYNTHETIC_IDENTIFIERS_ONLY" };
}

export function evaluateRollback(
  kind: "UNCOMMITTED_FAILURE" | "SHARED_MIGRATION_DOWN",
):
  | { outcome: "ROLLBACK_RECORDED"; repeatable: true }
  | { outcome: "REJECTED"; reason: "SHARED_DOWN_FORBIDDEN" } {
  if (kind === "SHARED_MIGRATION_DOWN") {
    return { outcome: "REJECTED", reason: "SHARED_DOWN_FORBIDDEN" };
  }
  return { outcome: "ROLLBACK_RECORDED", repeatable: true };
}

export function runSyntheticEmptyStartDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  d06aStatus: "EMPTY_START";
  ownerMinimalSet: "WITHHELD";
  notClaimed: readonly string[];
} {
  const auth = evaluateImportAuthorization("EMPTY_START_CATALOG");
  for (const domain of historicalImportDomains) {
    const blocked = evaluateHistoricalDomain({ domain, authorization: auth });
    if (
      blocked.outcome !== "REJECTED" ||
      blocked.reason !== "EMPTY_START_NO_IMPORT"
    ) {
      throw new Error(`${domain} must stay empty-start`);
    }
  }
  const real = evaluateImportAuthorization("REAL_FILE_IMPORT");
  if (real.outcome !== "REJECTED" || real.reason !== "REAL_IMPORT_FORBIDDEN") {
    throw new Error("real file import must stay forbidden");
  }
  const ownerSet = evaluateImportAuthorization("OWNER_MINIMAL_SET");
  if (
    ownerSet.outcome !== "REJECTED" ||
    ownerSet.reason !== "UNAUTHORIZED_MINIMAL_SET"
  ) {
    throw new Error("owner minimal set remains withheld");
  }
  const checksum = evaluateChecksumPlan({
    fileChecksum: "a".repeat(64),
    ledgerChecksum: "b".repeat(64),
  });
  if (
    checksum.outcome !== "REJECTED" ||
    checksum.reason !== "CHECKSUM_MISMATCH"
  ) {
    throw new Error("checksum mismatch must fail closed");
  }
  const merge = evaluatePatientMatch({ candidateCount: 2, autoMerge: true });
  if (merge.outcome !== "REJECTED" || merge.reason !== "AUTO_MERGE_FORBIDDEN") {
    throw new Error("auto-merge must stay forbidden");
  }
  const overwrite = evaluateOverwrite("LAST_WRITE_WINS");
  if (
    overwrite.outcome !== "REJECTED" ||
    overwrite.reason !== "SILENT_OVERWRITE_FORBIDDEN"
  ) {
    throw new Error("silent overwrite must stay forbidden");
  }
  const phi = evaluatePhiCarrier({ hasPhone: true });
  if (phi.outcome !== "REJECTED" || phi.reason !== "PHI_IN_REPO_FORBIDDEN") {
    throw new Error("PHI must not enter the repo");
  }
  const down = evaluateRollback("SHARED_MIGRATION_DOWN");
  if (down.outcome !== "REJECTED" || down.reason !== "SHARED_DOWN_FORBIDDEN") {
    throw new Error("shared migrations must not use DOWN scripts");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    d06aStatus: "EMPTY_START",
    ownerMinimalSet: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "INTEGRATION-VERIFIED", "E2E-VERIFIED"],
  };
}
