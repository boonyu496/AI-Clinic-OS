import { describe, expect, it, vi } from "vitest";
import { InMemoryPatientConfirmationGate } from "./in-memory-patient-confirmation-gate.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };

function issueInput(overrides: Record<string, unknown> = {}) {
  return {
    context,
    patientId: "patient-1",
    actorId: "doctor-1",
    idempotencyKey: "confirm-request-1",
    confirmationId: "123e4567-e89b-42d3-a456-426614174000",
    ...overrides,
  };
}

describe("InMemoryPatientConfirmationGate", () => {
  it("returns the same receipt for the same scoped confirmation request", async () => {
    const gate = new InMemoryPatientConfirmationGate();

    const first = await gate.issue(issueInput());
    const replay = await gate.issue(
      issueInput({ confirmationId: "123e4567-e89b-42d3-a456-426614174001" }),
    );

    expect(replay).toEqual(first);
    expect(first.patientId).toBe("patient-1");
  });

  it("binds a receipt only to its matching actor, scope, patient, and encounter request", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-2",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
  });

  it("rejects a receipt outside the original actor, patient, or scope", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());

    await expect(
      gate.bindToEncounter({
        context: { tenantId: "tenant-b", clinicId: "clinic-a" },
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-2",
        actorId: "doctor-2",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
  });

  it("fails closed after a process-lifetime receipt expires", async () => {
    vi.useFakeTimers();
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());
    vi.advanceTimersByTime(5 * 60 * 1000);

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
    vi.useRealTimers();
  });
});
