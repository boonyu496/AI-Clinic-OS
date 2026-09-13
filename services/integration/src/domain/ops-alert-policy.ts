/**
 * T-04 software-slice catalog: minimum operational alerts, duty, escalation,
 * retention and synthetic drills. This is not a production monitoring platform.
 */
export const productionOpsAlertCatalog = {
  catalogId: "clinic.p0.ops-alerts",
  catalogVersion: "1",
  staffingModel: "SOLO_DUAL_HAT",
  primaryDutyPrincipalId: "principal-clinic-lead-01",
  alternateEscalationPrincipalId: "alternate-escalation-contact-01",
  ackTargetMinutes: 15,
  certWarnDays: 30,
  certStopDays: 14,
  diskWarnFreeRatio: 0.1,
  diskStopFreeRatio: 0.05,
  alertRecordRetainDays: 365,
} as const;

export type OpsAlertId =
  | "ALERT-AUDIT-FAIL-CLOSED"
  | "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN"
  | "ALERT-STOCK-SYNC-UNKNOWN"
  | "ALERT-BILLING-SYNC-UNKNOWN"
  | "ALERT-BACKUP-FAILED"
  | "ALERT-DISK-PRESSURE"
  | "ALERT-CERT-EXPIRY";

export const requiredOpsAlertIds: readonly OpsAlertId[] = [
  "ALERT-AUDIT-FAIL-CLOSED",
  "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN",
  "ALERT-STOCK-SYNC-UNKNOWN",
  "ALERT-BILLING-SYNC-UNKNOWN",
  "ALERT-BACKUP-FAILED",
  "ALERT-DISK-PRESSURE",
  "ALERT-CERT-EXPIRY",
];

export type OpsAlertSeverity = "P0" | "P1";

export type OpsAlertAction =
  | "STOP_WRITE_AND_PAPER"
  | "STOP_AFFECTED_PATH_AND_RECONCILE"
  | "WARN_AND_SCHEDULE"
  | "STOP_NEW_PILOT_WINDOW";

export type OperationalEvent =
  | { kind: "APPLICATION_ERROR"; code: string }
  | { kind: "BACKUP"; status: "FAILED" | "OK" }
  | { kind: "DISK"; freeRatio: number }
  | { kind: "CERTIFICATE"; daysUntilExpiry: number };

export type AlertClassification =
  | {
      outcome: "ALERT";
      alertId: OpsAlertId;
      severity: OpsAlertSeverity;
      action: OpsAlertAction;
      productionChannel: "WITHHELD";
    }
  | { outcome: "CLEAR" }
  | { outcome: "IGNORED_NON_OPS" };

const REAL_IDENTITY = /\b(?:\d{17}[\dXx]|1[3-9]\d{9})\b/;

const AUDIT_FAIL_CODES = new Set([
  "CLINICAL_AUDIT_UNAVAILABLE",
  "PRESCRIPTION_AUDIT_FAILED",
  "PRESCRIPTION_SAFETY_AUDIT_FAILED",
  "DISPENSE_AUDIT_FAILED",
  "BILLING_AUDIT_FAILED",
  "ENCOUNTER_ACCESS_AUDIT_FAILED",
]);

export function classifyOperationalEvent(
  event: OperationalEvent,
): AlertClassification {
  if (event.kind === "APPLICATION_ERROR") {
    if (
      event.code.endsWith("_AUDIT_FAILED") ||
      AUDIT_FAIL_CODES.has(event.code)
    ) {
      return alert("ALERT-AUDIT-FAIL-CLOSED", "P0", "STOP_WRITE_AND_PAPER");
    }
    if (event.code === "CLINICAL_WRITE_OUTCOME_UNKNOWN") {
      return alert(
        "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN",
        "P0",
        "STOP_AFFECTED_PATH_AND_RECONCILE",
      );
    }
    if (event.code === "STOCK_POSTING_OUTCOME_UNKNOWN") {
      return alert(
        "ALERT-STOCK-SYNC-UNKNOWN",
        "P0",
        "STOP_AFFECTED_PATH_AND_RECONCILE",
      );
    }
    if (event.code === "ERPNEXT_BILLING_OUTCOME_UNKNOWN") {
      return alert(
        "ALERT-BILLING-SYNC-UNKNOWN",
        "P0",
        "STOP_AFFECTED_PATH_AND_RECONCILE",
      );
    }
    return { outcome: "IGNORED_NON_OPS" };
  }
  if (event.kind === "BACKUP") {
    if (event.status === "FAILED") {
      return alert("ALERT-BACKUP-FAILED", "P0", "STOP_WRITE_AND_PAPER");
    }
    return { outcome: "CLEAR" };
  }
  if (event.kind === "DISK") {
    if (event.freeRatio <= productionOpsAlertCatalog.diskStopFreeRatio) {
      return alert("ALERT-DISK-PRESSURE", "P0", "STOP_WRITE_AND_PAPER");
    }
    if (event.freeRatio <= productionOpsAlertCatalog.diskWarnFreeRatio) {
      return alert("ALERT-DISK-PRESSURE", "P1", "WARN_AND_SCHEDULE");
    }
    return { outcome: "CLEAR" };
  }
  if (event.daysUntilExpiry <= productionOpsAlertCatalog.certStopDays) {
    return alert("ALERT-CERT-EXPIRY", "P0", "STOP_NEW_PILOT_WINDOW");
  }
  if (event.daysUntilExpiry <= productionOpsAlertCatalog.certWarnDays) {
    return alert("ALERT-CERT-EXPIRY", "P1", "WARN_AND_SCHEDULE");
  }
  return { outcome: "CLEAR" };
}

export function acknowledgeAlert(input: {
  classification: Extract<AlertClassification, { outcome: "ALERT" }>;
  actorPrincipalId: string;
  stopWriteRecorded: boolean;
  requestedL5Action?: boolean;
}):
  | { outcome: "ACKNOWLEDGED"; actorPrincipalId: string }
  | {
      outcome: "REJECTED";
      reason:
        | "STOP_WRITE_RECORD_REQUIRED"
        | "ALTERNATE_L5_FORBIDDEN"
        | "UNKNOWN_ACTOR";
    } {
  const catalog = productionOpsAlertCatalog;
  const known =
    input.actorPrincipalId === catalog.primaryDutyPrincipalId ||
    input.actorPrincipalId === catalog.alternateEscalationPrincipalId;
  if (!known) {
    return { outcome: "REJECTED", reason: "UNKNOWN_ACTOR" };
  }
  if (
    input.actorPrincipalId === catalog.alternateEscalationPrincipalId &&
    input.requestedL5Action
  ) {
    return { outcome: "REJECTED", reason: "ALTERNATE_L5_FORBIDDEN" };
  }
  if (
    (input.classification.action === "STOP_WRITE_AND_PAPER" ||
      input.classification.action === "STOP_AFFECTED_PATH_AND_RECONCILE") &&
    !input.stopWriteRecorded
  ) {
    return { outcome: "REJECTED", reason: "STOP_WRITE_RECORD_REQUIRED" };
  }
  return {
    outcome: "ACKNOWLEDGED",
    actorPrincipalId: input.actorPrincipalId,
  };
}

export function escalateIfUnacked(input: {
  acknowledged: boolean;
  minutesSinceOpen: number;
  primaryReachable: boolean;
}):
  | { outcome: "WAITING_ACK" }
  | { outcome: "ALREADY_ACKED" }
  | {
      outcome: "ESCALATE_TO_ALTERNATE";
      alternatePrincipalId: string;
      permission: "STOP_WRITE_ONLY";
    } {
  if (input.acknowledged) {
    return { outcome: "ALREADY_ACKED" };
  }
  if (
    input.primaryReachable &&
    input.minutesSinceOpen < productionOpsAlertCatalog.ackTargetMinutes
  ) {
    return { outcome: "WAITING_ACK" };
  }
  return {
    outcome: "ESCALATE_TO_ALTERNATE",
    alternatePrincipalId:
      productionOpsAlertCatalog.alternateEscalationPrincipalId,
    permission: "STOP_WRITE_ONLY",
  };
}

export function evaluateOutboundChannel(
  channel: "SYNTHETIC_LOG" | "PRODUCTION_WEBHOOK" | "SMS",
):
  | { outcome: "ALLOWED_SYNTHETIC_ONLY" }
  | { outcome: "UNAVAILABLE_PRODUCTION_CHANNEL" } {
  if (channel === "SYNTHETIC_LOG") {
    return { outcome: "ALLOWED_SYNTHETIC_ONLY" };
  }
  return { outcome: "UNAVAILABLE_PRODUCTION_CHANNEL" };
}

export function retentionForAlertRecord(): {
  retainDays: number;
  appendOnly: true;
  allowedFields: readonly string[];
  forbidden: readonly string[];
} {
  return {
    retainDays: productionOpsAlertCatalog.alertRecordRetainDays,
    appendOnly: true,
    allowedFields: [
      "alertId",
      "severity",
      "action",
      "actorPrincipalId",
      "correlationId",
      "resultCode",
      "occurredAt",
    ],
    forbidden: ["patientName", "nationalId", "phone", "clinicalNote", "secret"],
  };
}

export function sanitizeAlertPayload(
  payload: unknown,
):
  | { outcome: "ACCEPTED"; classification: "SYNTHETIC_TEST_ONLY" }
  | { outcome: "REJECTED"; reason: "PHI_OR_UNCLASSIFIED_PAYLOAD" } {
  const blob = JSON.stringify(payload);
  const classified =
    payload !== null &&
    typeof payload === "object" &&
    (payload as { classification?: string }).classification ===
      "SYNTHETIC_TEST_ONLY";
  if (!classified || REAL_IDENTITY.test(blob)) {
    return { outcome: "REJECTED", reason: "PHI_OR_UNCLASSIFIED_PAYLOAD" };
  }
  return { outcome: "ACCEPTED", classification: "SYNTHETIC_TEST_ONLY" };
}

export function runSyntheticAlertDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  catalogId: string;
  fired: OpsAlertId[];
  stopWriteLatched: boolean;
  newPilotWindowStopped: boolean;
  productionChannel: "WITHHELD";
  notClaimed: readonly string[];
} {
  const fired = requiredOpsAlertIds.map((alertId) => {
    const event = syntheticEventFor(alertId);
    const classified = classifyOperationalEvent(event);
    if (classified.outcome !== "ALERT" || classified.alertId !== alertId) {
      throw new Error(`synthetic drill missed ${alertId}`);
    }
    return classified;
  });
  const audit = fired.find(
    (item) => item.alertId === "ALERT-AUDIT-FAIL-CLOSED",
  );
  if (!audit) {
    throw new Error("synthetic drill missing audit alert");
  }
  const ackWithoutRecord = acknowledgeAlert({
    classification: audit,
    actorPrincipalId: productionOpsAlertCatalog.primaryDutyPrincipalId,
    stopWriteRecorded: false,
  });
  if (
    ackWithoutRecord.outcome !== "REJECTED" ||
    ackWithoutRecord.reason !== "STOP_WRITE_RECORD_REQUIRED"
  ) {
    throw new Error("dual-hat ack must still record stop-write");
  }
  const ack = acknowledgeAlert({
    classification: audit,
    actorPrincipalId: productionOpsAlertCatalog.primaryDutyPrincipalId,
    stopWriteRecorded: true,
  });
  if (ack.outcome !== "ACKNOWLEDGED") {
    throw new Error("recorded stop-write must acknowledge");
  }
  const escalate = escalateIfUnacked({
    acknowledged: false,
    minutesSinceOpen: 16,
    primaryReachable: false,
  });
  if (escalate.outcome !== "ESCALATE_TO_ALTERNATE") {
    throw new Error("unacked P0 must escalate to alternate");
  }
  const channel = evaluateOutboundChannel("PRODUCTION_WEBHOOK");
  if (channel.outcome !== "UNAVAILABLE_PRODUCTION_CHANNEL") {
    throw new Error("production webhook must stay withheld");
  }
  const certStop = fired.find((item) => item.alertId === "ALERT-CERT-EXPIRY");
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    catalogId: productionOpsAlertCatalog.catalogId,
    fired: fired.map((item) => item.alertId),
    stopWriteLatched: true,
    newPilotWindowStopped: certStop?.action === "STOP_NEW_PILOT_WINDOW",
    productionChannel: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "CONTROLLED_PILOT_READY", "E2E-VERIFIED"],
  };
}

function alert(
  alertId: OpsAlertId,
  severity: OpsAlertSeverity,
  action: OpsAlertAction,
): Extract<AlertClassification, { outcome: "ALERT" }> {
  return {
    outcome: "ALERT",
    alertId,
    severity,
    action,
    productionChannel: "WITHHELD",
  };
}

function syntheticEventFor(alertId: OpsAlertId): OperationalEvent {
  switch (alertId) {
    case "ALERT-AUDIT-FAIL-CLOSED":
      return { kind: "APPLICATION_ERROR", code: "PRESCRIPTION_AUDIT_FAILED" };
    case "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN":
      return {
        kind: "APPLICATION_ERROR",
        code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
      };
    case "ALERT-STOCK-SYNC-UNKNOWN":
      return {
        kind: "APPLICATION_ERROR",
        code: "STOCK_POSTING_OUTCOME_UNKNOWN",
      };
    case "ALERT-BILLING-SYNC-UNKNOWN":
      return {
        kind: "APPLICATION_ERROR",
        code: "ERPNEXT_BILLING_OUTCOME_UNKNOWN",
      };
    case "ALERT-BACKUP-FAILED":
      return { kind: "BACKUP", status: "FAILED" };
    case "ALERT-DISK-PRESSURE":
      return { kind: "DISK", freeRatio: 0.04 };
    case "ALERT-CERT-EXPIRY":
      return { kind: "CERTIFICATE", daysUntilExpiry: 10 };
  }
}
