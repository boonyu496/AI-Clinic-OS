import { beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresPatientConfirmationAuditRepository } from "./patient-confirmation-audit-repository.js";

const query = vi.fn().mockResolvedValue({ rows: [] });
const repository = new PostgresPatientConfirmationAuditRepository({ query });
const input = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  patientId: "patient-1",
  actorId: "doctor-1",
  actorRole: "DOCTOR" as const,
  confirmationId: "123e4567-e89b-42d3-a456-426614174000",
  correlationId: "correlation-1",
};

describe("PostgresPatientConfirmationAuditRepository", () => {
  beforeEach(() => query.mockClear());

  it("records minimum confirmation evidence without patient demographics", async () => {
    await repository.recordConfirmation(input);

    expect(query).toHaveBeenCalledOnce();
    const [sql, parameters] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("patient_confirmation_audit_event");
    expect(sql).toContain("ON CONFLICT");
    expect(parameters).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "PATIENT_CONFIRMATION_RECORDED",
        "doctor-1",
        "DOCTOR",
        "patient-1",
        input.confirmationId,
        "correlation-1",
      ]),
    );
    expect(parameters).not.toContain("张三");
    expect(parameters.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("hashes the encounter request key instead of persisting the raw value", async () => {
    await repository.recordEncounterBinding({
      ...input,
      encounterIdempotencyKey: "encounter-request-secret-1",
    });

    const [, parameters] = query.mock.calls[0] as [string, unknown[]];
    expect(parameters).toContain(
      "PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST",
    );
    expect(parameters).not.toContain("encounter-request-secret-1");
    expect(parameters.at(-1)).toMatch(/^[a-f0-9]{64}$/);
  });
});
