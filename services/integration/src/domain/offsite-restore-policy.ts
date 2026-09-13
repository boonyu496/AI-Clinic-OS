/**
 * T-05 software-slice pin: Chengdu primary + Shanghai encrypted offsite
 * backups, isolated restore, and cross-system reconcile before writes resume.
 * Live COS/KMS remain withheld. This is not a measured production RPO.
 */
export const productionOffsiteRestorePin = {
  catalogId: "clinic.p0.offsite-restore",
  catalogVersion: "1",
  primaryRegion: "ap-chengdu",
  backupRegion: "ap-shanghai",
  encryption: "AES-256-GCM",
  kms: "WITHHELD",
  objectStorage: "WITHHELD",
  rpoTargetSeconds: 900,
  rtoTargetSeconds: 14_400,
  resumeActorPrincipalId: "principal-clinic-lead-01",
} as const;

export const offsiteBackupStreams = [
  "MEDPLUM_CLINICAL",
  "ERPNEXT_OPERATIONAL",
  "INTEGRATION_MAPPING_AUDIT",
] as const;

export type OffsiteBackupStream = (typeof offsiteBackupStreams)[number];

export type BackupEnvelope = {
  region: string;
  stream: OffsiteBackupStream | "MIXED";
  classification: "SYNTHETIC_TEST_ONLY" | string;
  encryption: string;
};

export function evaluateOffsiteChannel(
  channel: "SYNTHETIC_ENVELOPE" | "SHANGHAI_COS" | "PRODUCTION_KMS",
):
  | { outcome: "ALLOWED_SYNTHETIC_ONLY" }
  | { outcome: "UNAVAILABLE_OFFSITE_CHANNEL" } {
  if (channel === "SYNTHETIC_ENVELOPE") {
    return { outcome: "ALLOWED_SYNTHETIC_ONLY" };
  }
  return { outcome: "UNAVAILABLE_OFFSITE_CHANNEL" };
}

export function evaluateBackupEnvelope(envelope: BackupEnvelope):
  | { outcome: "ACCEPTED"; stream: OffsiteBackupStream }
  | {
      outcome: "REJECTED";
      reason:
        "WRONG_REGION" | "MIXED_FACT_SOURCE" | "UNENCRYPTED" | "UNCLASSIFIED";
    } {
  if (envelope.classification !== "SYNTHETIC_TEST_ONLY") {
    return { outcome: "REJECTED", reason: "UNCLASSIFIED" };
  }
  if (envelope.region !== productionOffsiteRestorePin.backupRegion) {
    return { outcome: "REJECTED", reason: "WRONG_REGION" };
  }
  if (envelope.encryption !== productionOffsiteRestorePin.encryption) {
    return { outcome: "REJECTED", reason: "UNENCRYPTED" };
  }
  if (envelope.stream === "MIXED") {
    return { outcome: "REJECTED", reason: "MIXED_FACT_SOURCE" };
  }
  return { outcome: "ACCEPTED", stream: envelope.stream };
}

export function restoreIsolated(input: {
  envelope: BackupEnvelope;
  target: "ISOLATED_LAB" | "PRODUCTION";
}):
  | {
      outcome: "RESTORED_READ_ONLY";
      stream: OffsiteBackupStream;
      stopWrite: true;
    }
  | {
      outcome: "REJECTED";
      reason:
        | "PRODUCTION_RESTORE_FORBIDDEN"
        | "WRONG_REGION"
        | "MIXED_FACT_SOURCE"
        | "UNENCRYPTED"
        | "UNCLASSIFIED";
    } {
  if (input.target === "PRODUCTION") {
    return { outcome: "REJECTED", reason: "PRODUCTION_RESTORE_FORBIDDEN" };
  }
  const accepted = evaluateBackupEnvelope(input.envelope);
  if (accepted.outcome !== "ACCEPTED") {
    return accepted;
  }
  return {
    outcome: "RESTORED_READ_ONLY",
    stream: accepted.stream,
    stopWrite: true,
  };
}

export function reconcileRestoredFacts(input: {
  clinicalHash: string;
  operationalHash: string;
  integrationHash: string;
  expectedClinicalHash: string;
  expectedOperationalHash: string;
  expectedIntegrationHash: string;
  paperPending: boolean;
  overwriteStrategy?: "LAST_WRITE_WINS";
}):
  | { outcome: "RECONCILED_READ_ONLY"; stopWrite: true }
  | {
      outcome: "FAIL_CLOSED";
      reason:
        | "RECONCILE_MISMATCH"
        | "PAPER_RECONCILE_REQUIRED"
        | "SILENT_OVERWRITE_FORBIDDEN";
    } {
  if (input.overwriteStrategy === "LAST_WRITE_WINS") {
    return { outcome: "FAIL_CLOSED", reason: "SILENT_OVERWRITE_FORBIDDEN" };
  }
  if (
    input.clinicalHash !== input.expectedClinicalHash ||
    input.operationalHash !== input.expectedOperationalHash ||
    input.integrationHash !== input.expectedIntegrationHash
  ) {
    return { outcome: "FAIL_CLOSED", reason: "RECONCILE_MISMATCH" };
  }
  if (input.paperPending) {
    return { outcome: "FAIL_CLOSED", reason: "PAPER_RECONCILE_REQUIRED" };
  }
  return { outcome: "RECONCILED_READ_ONLY", stopWrite: true };
}

export function resumeWritesAfterRestore(input: {
  reconcile: ReturnType<typeof reconcileRestoredFacts>;
  humanAuthorized: boolean;
  actorPrincipalId: string;
}):
  | {
      outcome: "RESUME_WRITES_SYNTHETIC_ONLY";
      actorPrincipalId: string;
      productionReady: false;
    }
  | {
      outcome: "REJECTED";
      reason: "NOT_RECONCILED" | "RESUME_WRITES_FORBIDDEN" | "UNKNOWN_ACTOR";
    } {
  if (input.reconcile.outcome !== "RECONCILED_READ_ONLY") {
    return { outcome: "REJECTED", reason: "NOT_RECONCILED" };
  }
  if (
    input.actorPrincipalId !==
    productionOffsiteRestorePin.resumeActorPrincipalId
  ) {
    return { outcome: "REJECTED", reason: "UNKNOWN_ACTOR" };
  }
  if (!input.humanAuthorized) {
    return { outcome: "REJECTED", reason: "RESUME_WRITES_FORBIDDEN" };
  }
  return {
    outcome: "RESUME_WRITES_SYNTHETIC_ONLY",
    actorPrincipalId: input.actorPrincipalId,
    productionReady: false,
  };
}

export function evaluateMeasuredObjectives(input: {
  environment: "SYNTHETIC_LAB" | "PRODUCTION";
  rpoSeconds: number;
  rtoSeconds: number;
  claimProductionReady?: boolean;
}):
  | {
      outcome: "SYNTHETIC_OBJECTIVES_RECORDED";
      rpoPassed: boolean;
      rtoPassed: boolean;
      evidenceGrade: "TESTED";
      productionReady: false;
    }
  | {
      outcome: "REJECTED";
      reason:
        "UNMEASURED_PRODUCTION_OBJECTIVE" | "PRODUCTION_READY_CLAIM_FORBIDDEN";
    } {
  if (input.claimProductionReady) {
    return { outcome: "REJECTED", reason: "PRODUCTION_READY_CLAIM_FORBIDDEN" };
  }
  if (input.environment === "PRODUCTION") {
    return { outcome: "REJECTED", reason: "UNMEASURED_PRODUCTION_OBJECTIVE" };
  }
  return {
    outcome: "SYNTHETIC_OBJECTIVES_RECORDED",
    rpoPassed: input.rpoSeconds <= productionOffsiteRestorePin.rpoTargetSeconds,
    rtoPassed: input.rtoSeconds <= productionOffsiteRestorePin.rtoTargetSeconds,
    evidenceGrade: "TESTED",
    productionReady: false,
  };
}

export function runSyntheticOffsiteRestoreDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  restoredStreams: OffsiteBackupStream[];
  stopWriteUntilHumanResume: true;
  offsiteChannel: "WITHHELD";
  notClaimed: readonly string[];
} {
  const restoredStreams: OffsiteBackupStream[] = [];
  for (const stream of offsiteBackupStreams) {
    const restored = restoreIsolated({
      envelope: {
        region: productionOffsiteRestorePin.backupRegion,
        stream,
        classification: "SYNTHETIC_TEST_ONLY",
        encryption: productionOffsiteRestorePin.encryption,
      },
      target: "ISOLATED_LAB",
    });
    if (restored.outcome !== "RESTORED_READ_ONLY") {
      throw new Error(`synthetic restore missed ${stream}`);
    }
    restoredStreams.push(restored.stream);
  }
  const mixed = evaluateBackupEnvelope({
    region: "ap-shanghai",
    stream: "MIXED",
    classification: "SYNTHETIC_TEST_ONLY",
    encryption: "AES-256-GCM",
  });
  if (mixed.outcome !== "REJECTED" || mixed.reason !== "MIXED_FACT_SOURCE") {
    throw new Error("mixed clinical/operational restore must fail closed");
  }
  const live = evaluateOffsiteChannel("SHANGHAI_COS");
  if (live.outcome !== "UNAVAILABLE_OFFSITE_CHANNEL") {
    throw new Error("live Shanghai COS must stay withheld");
  }
  const hashes = {
    clinicalHash: "c".repeat(64),
    operationalHash: "o".repeat(64),
    integrationHash: "i".repeat(64),
    expectedClinicalHash: "c".repeat(64),
    expectedOperationalHash: "o".repeat(64),
    expectedIntegrationHash: "i".repeat(64),
    paperPending: false,
  };
  const reconciled = reconcileRestoredFacts(hashes);
  const resumed = resumeWritesAfterRestore({
    reconcile: reconciled,
    humanAuthorized: true,
    actorPrincipalId: productionOffsiteRestorePin.resumeActorPrincipalId,
  });
  if (resumed.outcome !== "RESUME_WRITES_SYNTHETIC_ONLY") {
    throw new Error(
      "synthetic resume after reconcile must stay non-production",
    );
  }
  const productionClaim = evaluateMeasuredObjectives({
    environment: "PRODUCTION",
    rpoSeconds: 60,
    rtoSeconds: 60,
  });
  if (
    productionClaim.outcome !== "REJECTED" ||
    productionClaim.reason !== "UNMEASURED_PRODUCTION_OBJECTIVE"
  ) {
    throw new Error("production RPO must stay unmeasured");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    restoredStreams,
    stopWriteUntilHumanResume: true,
    offsiteChannel: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "INTEGRATION-VERIFIED", "E2E-VERIFIED"],
  };
}
