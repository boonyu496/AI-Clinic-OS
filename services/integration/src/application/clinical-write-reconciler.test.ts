import { describe, expect, it, vi } from "vitest";
import { ClinicalWriteReconciler } from "./clinical-write-reconciler.js";

describe("ClinicalWriteReconciler", () => {
  it("converges timeout-after-success by the same hashed idempotency reference", async () => {
    const findVitalSignByIdempotencyReference = vi.fn().mockResolvedValue({
      id: "observation-1",
      version: "3",
    });
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const reconciler = new ClinicalWriteReconciler(
      {
        findVitalSignByIdempotencyReference,
      } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-1",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "VITAL_SIGN_RECORD",
            patientId: "patient-1",
            idempotencyReference: "a".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );
    await expect(
      reconciler.reconcileOutstanding("reconcile-corr-1"),
    ).resolves.toEqual({ examined: 1, reconciled: 1, failed: 0 });
    expect(findVitalSignByIdempotencyReference).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "a".repeat(64),
    );
    expect(recordSuccess).toHaveBeenCalledWith({
      intentId: "intent-1",
      eventType: "CLINICAL_WRITE_RECONCILED",
      resourceType: "Observation",
      resourceId: "observation-1",
      resourceVersion: "3",
      correlationId: "reconcile-corr-1",
    });
  });

  it("leaves an intent outstanding when no matching FHIR resource exists", async () => {
    const recordSuccess = vi.fn();
    const reconciler = new ClinicalWriteReconciler(
      {
        findAllergyByIdempotencyReference: vi.fn().mockResolvedValue(undefined),
      } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-2",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "ALLERGY_VERIFY",
            patientId: "patient-1",
            idempotencyReference: "b".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );
    await expect(
      reconciler.reconcileOutstanding("reconcile-corr-2"),
    ).resolves.toEqual({ examined: 1, reconciled: 0, failed: 0 });
    expect(recordSuccess).not.toHaveBeenCalled();
  });

  it("reconciles a confirmed Condition without querying AllergyIntolerance", async () => {
    const findConditionByIdempotencyReference = vi.fn().mockResolvedValue({
      id: "condition-1",
      version: "2",
      encounterId: "encounter-1",
      clinicalStatus: "active",
      verificationStatus: "confirmed",
      code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
    });
    const findAllergyByIdempotencyReference = vi.fn();
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const reconciler = new ClinicalWriteReconciler(
      {
        findConditionByIdempotencyReference,
        findAllergyByIdempotencyReference,
      } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-condition",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "CONDITION_CONFIRM",
            patientId: "patient-1",
            encounterId: "encounter-1",
            idempotencyReference: "f".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );

    await expect(
      reconciler.reconcileOutstanding("reconcile-condition"),
    ).resolves.toEqual({ examined: 1, reconciled: 1, failed: 0 });
    expect(findConditionByIdempotencyReference).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "encounter-1",
      "f".repeat(64),
    );
    expect(findAllergyByIdempotencyReference).not.toHaveBeenCalled();
    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-condition",
        resourceType: "Condition",
        resourceId: "condition-1",
        resourceVersion: "2",
      }),
    );
  });

  it("leaves a non-final Condition intent outstanding", async () => {
    const recordSuccess = vi.fn();
    const reconciler = new ClinicalWriteReconciler(
      {
        findConditionByIdempotencyReference: vi.fn().mockResolvedValue({
          id: "condition-provisional",
          version: "1",
          encounterId: "encounter-1",
          clinicalStatus: "active",
          verificationStatus: "provisional",
          code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" }],
        }),
      } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-condition-provisional",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "CONDITION_CONFIRM",
            patientId: "patient-1",
            encounterId: "encounter-1",
            idempotencyReference: "d".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );

    await expect(
      reconciler.reconcileOutstanding("reconcile-condition-provisional"),
    ).resolves.toEqual({ examined: 1, reconciled: 0, failed: 0 });
    expect(recordSuccess).not.toHaveBeenCalled();
  });

  it("reconciles a voided Condition without querying AllergyIntolerance", async () => {
    const findConditionByIdempotencyReference = vi.fn().mockResolvedValue({
      id: "condition-1",
      version: "3",
      encounterId: "encounter-1",
      verificationStatus: "entered-in-error",
      code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
    });
    const findAllergyByIdempotencyReference = vi.fn();
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const reconciler = new ClinicalWriteReconciler(
      {
        findConditionByIdempotencyReference,
        findAllergyByIdempotencyReference,
      } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-condition-void",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "CONDITION_VOID",
            patientId: "patient-1",
            encounterId: "encounter-1",
            idempotencyReference: "e".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );
    await expect(
      reconciler.reconcileOutstanding("reconcile-condition-void"),
    ).resolves.toEqual({ examined: 1, reconciled: 1, failed: 0 });
    expect(findAllergyByIdempotencyReference).not.toHaveBeenCalled();
    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-condition-void",
        resourceType: "Condition",
        resourceId: "condition-1",
        resourceVersion: "3",
      }),
    );
  });

  it("reconciles an Encounter completion without issuing another update", async () => {
    const findCompletedEncounterByIdempotencyReference = vi
      .fn()
      .mockResolvedValue({
        id: "encounter-1",
        patientId: "patient-1",
        status: "finished",
        startedAt: "2026-09-11T01:00:00.000Z",
        endedAt: "2026-09-11T02:00:00.000Z",
        version: "8",
      });
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const reconciler = new ClinicalWriteReconciler(
      { findCompletedEncounterByIdempotencyReference } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-encounter",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "ENCOUNTER_COMPLETE",
            patientId: "patient-1",
            encounterId: "encounter-1",
            idempotencyReference: "e".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );

    await expect(
      reconciler.reconcileOutstanding("reconcile-encounter"),
    ).resolves.toEqual({ examined: 1, reconciled: 1, failed: 0 });
    expect(findCompletedEncounterByIdempotencyReference).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "e".repeat(64),
    );
    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-encounter",
        resourceType: "Encounter",
        resourceId: "encounter-1",
        resourceVersion: "8",
      }),
    );
  });

  it("continues reconciling later candidates when one provider lookup fails", async () => {
    const findVitalSignByIdempotencyReference = vi
      .fn()
      .mockRejectedValueOnce(new Error("provider unavailable"))
      .mockResolvedValueOnce({ id: "observation-2", version: "4" });
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const reconciler = new ClinicalWriteReconciler(
      { findVitalSignByIdempotencyReference } as never,
      {
        listOutstanding: vi.fn().mockResolvedValue([
          {
            intentId: "intent-failed",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "VITAL_SIGN_RECORD",
            patientId: "patient-1",
            idempotencyReference: "c".repeat(64),
          },
          {
            intentId: "intent-succeeded",
            context: { tenantId: "tenant-a", clinicId: "clinic-a" },
            operation: "VITAL_SIGN_RECORD",
            patientId: "patient-2",
            idempotencyReference: "d".repeat(64),
          },
        ]),
        recordSuccess,
      } as never,
    );

    await expect(
      reconciler.reconcileOutstanding("reconcile-corr-3"),
    ).resolves.toEqual({ examined: 2, reconciled: 1, failed: 1 });
    expect(recordSuccess).toHaveBeenCalledTimes(1);
    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ intentId: "intent-succeeded" }),
    );
  });
});
