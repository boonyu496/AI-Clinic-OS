import { describe, expect, it } from "vitest";
import {
  acknowledgeAlert,
  classifyOperationalEvent,
  escalateIfUnacked,
  evaluateOutboundChannel,
  productionOpsAlertCatalog,
  requiredOpsAlertIds,
  retentionForAlertRecord,
  runSyntheticAlertDrill,
  sanitizeAlertPayload,
} from "./ops-alert-policy.js";

describe("production ops alert catalog", () => {
  it("pins the solo dual-hat duty model without requiring a hospital ops desk", () => {
    expect(productionOpsAlertCatalog).toMatchObject({
      catalogId: "clinic.p0.ops-alerts",
      catalogVersion: "1",
      staffingModel: "SOLO_DUAL_HAT",
      primaryDutyPrincipalId: "principal-clinic-lead-01",
      alternateEscalationPrincipalId: "alternate-escalation-contact-01",
      ackTargetMinutes: 15,
    });
    expect(requiredOpsAlertIds).toHaveLength(7);
  });
});

describe("classifyOperationalEvent", () => {
  it("maps audit failure and unknown clinical/stock/billing outcomes to P0 alerts", () => {
    expect(
      classifyOperationalEvent({
        kind: "APPLICATION_ERROR",
        code: "PRESCRIPTION_SAFETY_AUDIT_FAILED",
      }),
    ).toMatchObject({
      alertId: "ALERT-AUDIT-FAIL-CLOSED",
      severity: "P0",
      action: "STOP_WRITE_AND_PAPER",
      productionChannel: "WITHHELD",
    });
    expect(
      classifyOperationalEvent({
        kind: "APPLICATION_ERROR",
        code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
      }),
    ).toMatchObject({
      alertId: "ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN",
      action: "STOP_AFFECTED_PATH_AND_RECONCILE",
    });
    expect(
      classifyOperationalEvent({
        kind: "APPLICATION_ERROR",
        code: "STOCK_POSTING_OUTCOME_UNKNOWN",
      }),
    ).toMatchObject({ alertId: "ALERT-STOCK-SYNC-UNKNOWN" });
    expect(
      classifyOperationalEvent({
        kind: "APPLICATION_ERROR",
        code: "ERPNEXT_BILLING_OUTCOME_UNKNOWN",
      }),
    ).toMatchObject({ alertId: "ALERT-BILLING-SYNC-UNKNOWN" });
  });

  it("alerts backup failure, disk stop/warn, and certificate windows from D-02", () => {
    expect(
      classifyOperationalEvent({ kind: "BACKUP", status: "FAILED" }),
    ).toMatchObject({
      alertId: "ALERT-BACKUP-FAILED",
      action: "STOP_WRITE_AND_PAPER",
    });
    expect(
      classifyOperationalEvent({ kind: "DISK", freeRatio: 0.04 }),
    ).toMatchObject({
      alertId: "ALERT-DISK-PRESSURE",
      severity: "P0",
      action: "STOP_WRITE_AND_PAPER",
    });
    expect(
      classifyOperationalEvent({ kind: "DISK", freeRatio: 0.08 }),
    ).toMatchObject({
      alertId: "ALERT-DISK-PRESSURE",
      severity: "P1",
    });
    expect(
      classifyOperationalEvent({ kind: "CERTIFICATE", daysUntilExpiry: 10 }),
    ).toMatchObject({
      alertId: "ALERT-CERT-EXPIRY",
      action: "STOP_NEW_PILOT_WINDOW",
    });
    expect(
      classifyOperationalEvent({ kind: "CERTIFICATE", daysUntilExpiry: 20 }),
    ).toMatchObject({
      alertId: "ALERT-CERT-EXPIRY",
      severity: "P1",
    });
    expect(
      classifyOperationalEvent({ kind: "CERTIFICATE", daysUntilExpiry: 40 }),
    ).toEqual({ outcome: "CLEAR" });
  });

  it("does not invent alerts for unrelated application errors", () => {
    expect(
      classifyOperationalEvent({
        kind: "APPLICATION_ERROR",
        code: "VALIDATION_ERROR",
      }),
    ).toEqual({ outcome: "IGNORED_NON_OPS" });
  });
});

describe("duty, escalation and retention", () => {
  const auditAlert = classifyOperationalEvent({
    kind: "APPLICATION_ERROR",
    code: "BILLING_AUDIT_FAILED",
  });

  it("requires a stop-write record even when the same person is dual-hatted", () => {
    if (auditAlert.outcome !== "ALERT") {
      throw new Error("expected alert");
    }
    expect(
      acknowledgeAlert({
        classification: auditAlert,
        actorPrincipalId: "principal-clinic-lead-01",
        stopWriteRecorded: false,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "STOP_WRITE_RECORD_REQUIRED",
    });
    expect(
      acknowledgeAlert({
        classification: auditAlert,
        actorPrincipalId: "principal-clinic-lead-01",
        stopWriteRecorded: true,
      }),
    ).toEqual({
      outcome: "ACKNOWLEDGED",
      actorPrincipalId: "principal-clinic-lead-01",
    });
  });

  it("keeps the night alternate at stop-write only and escalates after the 15-minute target", () => {
    if (auditAlert.outcome !== "ALERT") {
      throw new Error("expected alert");
    }
    expect(
      acknowledgeAlert({
        classification: auditAlert,
        actorPrincipalId: "alternate-escalation-contact-01",
        stopWriteRecorded: true,
        requestedL5Action: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "ALTERNATE_L5_FORBIDDEN",
    });
    expect(
      escalateIfUnacked({
        acknowledged: false,
        minutesSinceOpen: 10,
        primaryReachable: true,
      }),
    ).toEqual({ outcome: "WAITING_ACK" });
    expect(
      escalateIfUnacked({
        acknowledged: false,
        minutesSinceOpen: 16,
        primaryReachable: true,
      }),
    ).toEqual({
      outcome: "ESCALATE_TO_ALTERNATE",
      alternatePrincipalId: "alternate-escalation-contact-01",
      permission: "STOP_WRITE_ONLY",
    });
  });

  it("keeps alert records append-only, without PHI, and withholds production channels", () => {
    expect(retentionForAlertRecord()).toMatchObject({
      retainDays: 365,
      appendOnly: true,
    });
    expect(evaluateOutboundChannel("SMS")).toEqual({
      outcome: "UNAVAILABLE_PRODUCTION_CHANNEL",
    });
    expect(
      sanitizeAlertPayload({
        classification: "SYNTHETIC_TEST_ONLY",
        nationalId: "110101199001011234",
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "PHI_OR_UNCLASSIFIED_PAYLOAD",
    });
    expect(
      sanitizeAlertPayload({
        classification: "SYNTHETIC_TEST_ONLY",
        correlationId: "syn-alert-1",
      }),
    ).toEqual({
      outcome: "ACCEPTED",
      classification: "SYNTHETIC_TEST_ONLY",
    });
  });
});

describe("runSyntheticAlertDrill", () => {
  it("fires the minimum catalog, latches stop-write, and does not claim production readiness", () => {
    const drill = runSyntheticAlertDrill();
    expect(drill.ok).toBe(true);
    expect(drill.fired).toEqual([...requiredOpsAlertIds]);
    expect(drill.stopWriteLatched).toBe(true);
    expect(drill.newPilotWindowStopped).toBe(true);
    expect(drill.productionChannel).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "CONTROLLED_PILOT_READY"]),
    );
  });
});
