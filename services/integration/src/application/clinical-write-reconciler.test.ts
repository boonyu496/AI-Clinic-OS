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
    ).resolves.toEqual({ examined: 1, reconciled: 1 });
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
    ).resolves.toEqual({ examined: 1, reconciled: 0 });
    expect(recordSuccess).not.toHaveBeenCalled();
  });
});
