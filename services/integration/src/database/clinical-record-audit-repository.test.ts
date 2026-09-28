import { describe, expect, it, vi } from "vitest";
import type { ClinicalRecordAuditInput } from "../ports/clinical-record-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";
import { PostgresClinicalRecordAuditRepository } from "./clinical-record-audit-repository.js";

const success: ClinicalRecordAuditInput = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  actorId: "doctor-1",
  actorRole: "DOCTOR",
  correlationId: "retry-correlation",
  action: "NOTE_CONFIRM",
  outcome: "SUCCEEDED",
  patientId: "patient-1",
  encounterId: "encounter-1",
  resourceType: "EncounterNote",
  resourceId: "revision-1",
  idempotencyKey: "note-confirm-1",
  operationId: "a".repeat(64),
};

function prior(input: ClinicalRecordAuditInput) {
  return {
    tenant_id: input.tenantId,
    clinic_id: input.clinicId,
    actor_id: input.actorId,
    actor_role: input.actorRole,
    patient_id: input.patientId,
    encounter_id: input.encounterId,
    resource_type: input.resourceType,
    resource_id: input.resourceId,
  };
}

describe("PostgresClinicalRecordAuditRepository", () => {
  it("reads only the scoped original note operation and treats ATTEMPTED as unknown", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ event_type: "NOTE_CONFIRM:ATTEMPTED", resource_id: null }],
    });
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);
    const outcome = await repository.findNoteOperationOutcome({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      patientId: "patient-1",
      encounterId: "encounter-1",
      operationId: "a".repeat(64),
      action: "NOTE_CONFIRM",
    });

    expect(outcome).toEqual({ status: "OUTCOME_UNKNOWN" });
    expect(query.mock.calls[0]?.[0]).toContain("actor_id = $3");
    expect(query.mock.calls[0]?.[1]).toEqual([
      "tenant-a",
      "clinic-a",
      "doctor-1",
      "patient-1",
      "encounter-1",
      "a".repeat(64),
      "NOTE_CONFIRM:ATTEMPTED",
      "NOTE_CONFIRM:SUCCEEDED",
      "NOTE_CONFIRM:OUTCOME_UNKNOWN",
      "NOTE_CONFIRM:FAILED",
    ]);
  });

  it("returns an exact confirmed resource only after a success audit", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ event_type: "NOTE_CONFIRM:SUCCEEDED", resource_id: "rev-1" }],
    });
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);
    await expect(
      repository.findNoteOperationOutcome({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        actorId: "doctor-1",
        patientId: "patient-1",
        encounterId: "encounter-1",
        operationId: "a".repeat(64),
        action: "NOTE_CONFIRM",
      }),
    ).resolves.toEqual({ status: "SUCCEEDED", resourceId: "rev-1" });
  });

  it("accepts only an identical already-recorded success for the same operation", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [prior(success)] });
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);

    await expect(repository.append(success)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][0]).toContain("ON CONFLICT DO NOTHING");
    expect(query.mock.calls[1][1]).toEqual([
      success.operationId,
      "NOTE_CONFIRM:SUCCEEDED",
    ]);
  });

  it("fails closed when an existing success belongs to another actor or resource", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [prior({ ...success, actorId: "another-doctor" })],
      });
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);

    await expect(repository.append(success)).rejects.toThrow(
      "Clinical audit success replay does not match original operation",
    );
  });

  it("appends every failed attempt instead of collapsing it into one terminal row", async () => {
    const failed: ClinicalRecordAuditInput = {
      ...success,
      outcome: "FAILED",
      failureCode: "IDEMPOTENCY_KEY_REUSED",
    };
    const query = vi.fn().mockResolvedValue({ rows: [{ id: "audit-1" }] });
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);

    await repository.append(failed);
    await repository.append(failed);

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[0]).not.toContain("ON CONFLICT");
    expect(query.mock.calls[1]?.[0]).not.toContain("ON CONFLICT");
  });

  it("does not turn an unavailable audit store into a successful replay", async () => {
    const query = vi.fn().mockRejectedValue(new Error("audit unavailable"));
    const repository = new PostgresClinicalRecordAuditRepository({
      query,
    } as SqlExecutor);

    await expect(repository.append(success)).rejects.toThrow(
      "audit unavailable",
    );
  });
});
