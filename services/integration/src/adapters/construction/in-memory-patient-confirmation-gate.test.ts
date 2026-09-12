import { afterEach, describe, expect, it, vi } from "vitest";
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

afterEach(() => {
  vi.useRealTimers();
});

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

  it("allows an idempotent retry but rejects the same receipt for another encounter request", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());
    const binding = {
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterIdempotencyKey: "encounter-request-1",
    };

    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        ...binding,
        encounterIdempotencyKey: "encounter-request-2",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
  });

  it("rejects cross-tenant receipt use", async () => {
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
  });

  it("rejects cross-actor receipt use", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-2",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
  });

  it("rejects cross-patient receipt use", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());

    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-2",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_FORBIDDEN" });
  });

  it("fails closed when a receipt reaches its five-minute expiry", async () => {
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
  });

  it("attaches an Encounter id so later workspace reads can show recorded confirmation", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());
    await gate.bindToEncounter({
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterIdempotencyKey: "encounter-request-1",
    });
    await gate.attachBoundEncounter({
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      encounterId: "encounter-1",
    });

    await expect(
      gate.findBoundEncounter({
        context,
        patientId: "patient-1",
        encounterId: "encounter-1",
      }),
    ).resolves.toBe(true);
    await expect(
      gate.findBoundEncounter({
        context,
        patientId: "patient-2",
        encounterId: "encounter-1",
      }),
    ).resolves.toBe(false);
  });

  it("binds one receipt idempotently to an Appointment and excludes Encounter reuse", async () => {
    const gate = new InMemoryPatientConfirmationGate();
    const receipt = await gate.issue(issueInput());
    const binding = {
      context,
      patientId: "patient-1",
      actorId: "doctor-1",
      confirmationId: receipt.id,
      appointmentIdempotencyKey: "appointment-request-1",
    };

    await expect(gate.bindToAppointment(binding)).resolves.toBeUndefined();
    await expect(gate.bindToAppointment(binding)).resolves.toBeUndefined();
    await expect(
      gate.bindToAppointment({
        ...binding,
        appointmentIdempotencyKey: "appointment-request-2",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
    await expect(
      gate.bindToEncounter({
        context,
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId: receipt.id,
        encounterIdempotencyKey: "encounter-request-1",
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_ALREADY_BOUND" });
  });
});
