import { describe, expect, it } from "vitest";
import {
  evaluateChecksumPlan,
  evaluateHistoricalDomain,
  evaluateImportAuthorization,
  evaluateOverwrite,
  evaluatePatientMatch,
  evaluatePhiCarrier,
  evaluateReconcileReport,
  evaluateRollback,
  historicalImportDomains,
  historicalImportPin,
  runSyntheticEmptyStartDrill,
} from "./historical-import-policy.js";

describe("historical import pin", () => {
  it("keeps D-06A empty-start and withholds the owner minimal set", () => {
    expect(historicalImportPin).toMatchObject({
      d06aStatus: "EMPTY_START",
      toolReuse: "ACI-0135",
      ownerMinimalSet: "WITHHELD",
      autoRepair: false,
      silentOverwrite: "FORBIDDEN",
    });
    expect(historicalImportDomains).toEqual([
      "PATIENT",
      "DRUG_CATALOG",
      "STOCK_BATCH",
      "OPENING_AR",
    ]);
  });
});

describe("authorization and domains", () => {
  it("allows the empty-start catalog and withholds real import", () => {
    const empty = evaluateImportAuthorization("EMPTY_START_CATALOG");
    expect(empty).toEqual({ outcome: "ALLOWED_EMPTY_START" });
    expect(evaluateImportAuthorization("OWNER_MINIMAL_SET")).toEqual({
      outcome: "REJECTED",
      reason: "UNAUTHORIZED_MINIMAL_SET",
    });
    expect(evaluateImportAuthorization("REAL_FILE_IMPORT")).toEqual({
      outcome: "REJECTED",
      reason: "REAL_IMPORT_FORBIDDEN",
    });
    expect(
      evaluateHistoricalDomain({
        domain: "PATIENT",
        authorization: empty,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "EMPTY_START_NO_IMPORT" });
  });
});

describe("ACI-0135 reuse gates", () => {
  it("fail-closes checksum mismatch and skips matched schema files", () => {
    expect(
      evaluateChecksumPlan({
        fileChecksum: "a".repeat(64),
        ledgerChecksum: "b".repeat(64),
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "CHECKSUM_MISMATCH",
      safeDefault: "STOP_NO_WRITE",
    });
    expect(
      evaluateChecksumPlan({
        fileChecksum: "a".repeat(64),
        ledgerChecksum: "a".repeat(64),
      }),
    ).toEqual({ outcome: "SKIP_MATCHED" });
    expect(evaluateChecksumPlan({ fileChecksum: "a".repeat(64) })).toEqual({
      outcome: "APPLY_SYNTHETIC_SCHEMA_ONLY",
    });
  });

  it("requires human match confirmation and forbids auto-merge or last-write-wins", () => {
    expect(evaluatePatientMatch({ candidateCount: 2 })).toEqual({
      outcome: "HUMAN_CONFIRMATION_REQUIRED",
    });
    expect(
      evaluatePatientMatch({ candidateCount: 2, autoMerge: true }),
    ).toEqual({ outcome: "REJECTED", reason: "AUTO_MERGE_FORBIDDEN" });
    expect(evaluateOverwrite("LAST_WRITE_WINS")).toEqual({
      outcome: "REJECTED",
      reason: "SILENT_OVERWRITE_FORBIDDEN",
    });
    expect(evaluateOverwrite("FAIL_CLOSED")).toEqual({
      outcome: "FAIL_CLOSED",
    });
  });

  it("reports gaps without auto-repair and forbids PHI carriers", () => {
    expect(
      evaluateReconcileReport({ autoRepair: true, gaps: ["mapping"] }),
    ).toEqual({ outcome: "REJECTED", reason: "AUTO_REPAIR_FORBIDDEN" });
    expect(
      evaluateReconcileReport({ autoRepair: false, gaps: ["mapping"] }),
    ).toEqual({
      outcome: "OPEN_GAP_REPORTED",
      autoRepair: false,
      gaps: ["mapping"],
    });
    expect(evaluatePhiCarrier({ hasNationalId: true })).toEqual({
      outcome: "REJECTED",
      reason: "PHI_IN_REPO_FORBIDDEN",
    });
    expect(evaluatePhiCarrier({})).toEqual({
      outcome: "SYNTHETIC_IDENTIFIERS_ONLY",
    });
  });

  it("records uncommitted rollback and forbids shared DOWN scripts", () => {
    expect(evaluateRollback("UNCOMMITTED_FAILURE")).toEqual({
      outcome: "ROLLBACK_RECORDED",
      repeatable: true,
    });
    expect(evaluateRollback("SHARED_MIGRATION_DOWN")).toEqual({
      outcome: "REJECTED",
      reason: "SHARED_DOWN_FORBIDDEN",
    });
  });
});

describe("runSyntheticEmptyStartDrill", () => {
  it("keeps empty-start, withholds the owner set, and does not claim production-ready", () => {
    const drill = runSyntheticEmptyStartDrill();
    expect(drill.ok).toBe(true);
    expect(drill.d06aStatus).toBe("EMPTY_START");
    expect(drill.ownerMinimalSet).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "INTEGRATION-VERIFIED"]),
    );
  });
});
