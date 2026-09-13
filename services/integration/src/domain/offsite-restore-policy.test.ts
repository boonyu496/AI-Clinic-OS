import { describe, expect, it } from "vitest";
import {
  evaluateBackupEnvelope,
  evaluateMeasuredObjectives,
  evaluateOffsiteChannel,
  offsiteBackupStreams,
  productionOffsiteRestorePin,
  reconcileRestoredFacts,
  restoreIsolated,
  resumeWritesAfterRestore,
  runSyntheticOffsiteRestoreDrill,
} from "./offsite-restore-policy.js";

const syntheticEnvelope = {
  region: "ap-shanghai",
  stream: "MEDPLUM_CLINICAL" as const,
  classification: "SYNTHETIC_TEST_ONLY" as const,
  encryption: "AES-256-GCM",
};

describe("production offsite restore pin", () => {
  it("locks Chengdu primary and Shanghai encrypted backups without claiming KMS is assembled", () => {
    expect(productionOffsiteRestorePin).toMatchObject({
      primaryRegion: "ap-chengdu",
      backupRegion: "ap-shanghai",
      encryption: "AES-256-GCM",
      kms: "WITHHELD",
      objectStorage: "WITHHELD",
      rpoTargetSeconds: 900,
      rtoTargetSeconds: 14_400,
    });
    expect(offsiteBackupStreams).toEqual([
      "MEDPLUM_CLINICAL",
      "ERPNEXT_OPERATIONAL",
      "INTEGRATION_MAPPING_AUDIT",
    ]);
  });
});

describe("offsite channel and envelope", () => {
  it("allows synthetic envelopes and withholds live Shanghai COS/KMS", () => {
    expect(evaluateOffsiteChannel("SYNTHETIC_ENVELOPE")).toEqual({
      outcome: "ALLOWED_SYNTHETIC_ONLY",
    });
    expect(evaluateOffsiteChannel("SHANGHAI_COS")).toEqual({
      outcome: "UNAVAILABLE_OFFSITE_CHANNEL",
    });
    expect(evaluateOffsiteChannel("PRODUCTION_KMS")).toEqual({
      outcome: "UNAVAILABLE_OFFSITE_CHANNEL",
    });
  });

  it("rejects mixed fact sources, wrong region, and unencrypted packs", () => {
    expect(
      evaluateBackupEnvelope({ ...syntheticEnvelope, stream: "MIXED" }),
    ).toEqual({ outcome: "REJECTED", reason: "MIXED_FACT_SOURCE" });
    expect(
      evaluateBackupEnvelope({ ...syntheticEnvelope, region: "ap-beijing" }),
    ).toEqual({ outcome: "REJECTED", reason: "WRONG_REGION" });
    expect(
      evaluateBackupEnvelope({ ...syntheticEnvelope, encryption: "NONE" }),
    ).toEqual({ outcome: "REJECTED", reason: "UNENCRYPTED" });
  });
});

describe("isolated restore and reconcile", () => {
  it("restores synthetic streams read-only and never into production", () => {
    expect(
      restoreIsolated({ envelope: syntheticEnvelope, target: "ISOLATED_LAB" }),
    ).toEqual({
      outcome: "RESTORED_READ_ONLY",
      stream: "MEDPLUM_CLINICAL",
      stopWrite: true,
    });
    expect(
      restoreIsolated({ envelope: syntheticEnvelope, target: "PRODUCTION" }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "PRODUCTION_RESTORE_FORBIDDEN",
    });
  });

  it("fail-closes on hash mismatch, pending paper, or last-write-wins overwrite", () => {
    const matching = {
      clinicalHash: "c".repeat(64),
      operationalHash: "o".repeat(64),
      integrationHash: "i".repeat(64),
      expectedClinicalHash: "c".repeat(64),
      expectedOperationalHash: "o".repeat(64),
      expectedIntegrationHash: "i".repeat(64),
      paperPending: false,
    };
    expect(reconcileRestoredFacts(matching)).toEqual({
      outcome: "RECONCILED_READ_ONLY",
      stopWrite: true,
    });
    expect(
      reconcileRestoredFacts({
        ...matching,
        operationalHash: "x".repeat(64),
      }),
    ).toEqual({ outcome: "FAIL_CLOSED", reason: "RECONCILE_MISMATCH" });
    expect(reconcileRestoredFacts({ ...matching, paperPending: true })).toEqual(
      {
        outcome: "FAIL_CLOSED",
        reason: "PAPER_RECONCILE_REQUIRED",
      },
    );
    expect(
      reconcileRestoredFacts({
        ...matching,
        overwriteStrategy: "LAST_WRITE_WINS",
      }),
    ).toEqual({
      outcome: "FAIL_CLOSED",
      reason: "SILENT_OVERWRITE_FORBIDDEN",
    });
  });

  it("resumes writes only after reconcile and human authorization, still not production-ready", () => {
    const reconcile = reconcileRestoredFacts({
      clinicalHash: "c".repeat(64),
      operationalHash: "o".repeat(64),
      integrationHash: "i".repeat(64),
      expectedClinicalHash: "c".repeat(64),
      expectedOperationalHash: "o".repeat(64),
      expectedIntegrationHash: "i".repeat(64),
      paperPending: false,
    });
    expect(
      resumeWritesAfterRestore({
        reconcile,
        humanAuthorized: false,
        actorPrincipalId: "principal-clinic-lead-01",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "RESUME_WRITES_FORBIDDEN" });
    expect(
      resumeWritesAfterRestore({
        reconcile,
        humanAuthorized: true,
        actorPrincipalId: "principal-clinic-lead-01",
      }),
    ).toEqual({
      outcome: "RESUME_WRITES_SYNTHETIC_ONLY",
      actorPrincipalId: "principal-clinic-lead-01",
      productionReady: false,
    });
  });
});

describe("RPO/RTO claims", () => {
  it("records synthetic lab objectives but rejects production measurement claims", () => {
    expect(
      evaluateMeasuredObjectives({
        environment: "SYNTHETIC_LAB",
        rpoSeconds: 120,
        rtoSeconds: 600,
      }),
    ).toMatchObject({
      outcome: "SYNTHETIC_OBJECTIVES_RECORDED",
      rpoPassed: true,
      rtoPassed: true,
      evidenceGrade: "TESTED",
      productionReady: false,
    });
    expect(
      evaluateMeasuredObjectives({
        environment: "PRODUCTION",
        rpoSeconds: 60,
        rtoSeconds: 60,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNMEASURED_PRODUCTION_OBJECTIVE",
    });
    expect(
      evaluateMeasuredObjectives({
        environment: "SYNTHETIC_LAB",
        rpoSeconds: 1,
        rtoSeconds: 1,
        claimProductionReady: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "PRODUCTION_READY_CLAIM_FORBIDDEN",
    });
  });
});

describe("runSyntheticOffsiteRestoreDrill", () => {
  it("restores all three streams, keeps COS withheld, and does not claim production RPO", () => {
    const drill = runSyntheticOffsiteRestoreDrill();
    expect(drill.ok).toBe(true);
    expect(drill.restoredStreams).toEqual([...offsiteBackupStreams]);
    expect(drill.stopWriteUntilHumanResume).toBe(true);
    expect(drill.offsiteChannel).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "INTEGRATION-VERIFIED"]),
    );
  });
});
