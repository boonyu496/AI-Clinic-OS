import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AppointmentSummary } from "../domain/appointment.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

const patient = {
  id: "patient-1",
  displayName: "合成患者一",
  maskedPhone: "138****0001",
  matchedBy: [] as [],
  requiresHumanConfirmation: true as const,
};

const booked: AppointmentSummary = {
  id: "appointment-1",
  patient,
  status: "booked",
  scheduledStart: "2026-09-12T09:00:00.000Z",
  scheduledEnd: "2026-09-12T09:30:00.000Z",
  reasonCode: "FOLLOW_UP",
  version: "1",
};

function gateway(overrides: Partial<ClinicalGateway> = {}): ClinicalGateway {
  return {
    checkReady: vi.fn(),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn().mockResolvedValue(patient),
    registerPatient: vi.fn().mockResolvedValue(patient),
    startEncounter: vi.fn(),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
    listAppointments: vi.fn().mockResolvedValue([booked]),
    createAppointment: vi.fn().mockResolvedValue(booked),
    getAppointment: vi.fn().mockResolvedValue(booked),
    transitionAppointment: vi.fn().mockImplementation(async (input) => ({
      ...booked,
      status: input.targetStatus,
      version: "2",
      ...(input.cancellationCode
        ? { cancellationCode: input.cancellationCode }
        : {}),
    })),
    ...overrides,
  };
}

function dependencies(
  overrides: {
    gateway?: ClinicalGateway;
    auditAppend?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const bindToAppointment = vi.fn().mockResolvedValue(undefined);
  const attachBoundAppointment = vi.fn().mockResolvedValue(undefined);
  const recordAppointmentBinding = vi.fn().mockResolvedValue(undefined);
  const auditAppend =
    overrides.auditAppend ?? vi.fn().mockResolvedValue(undefined);
  const clinicalGateway = overrides.gateway ?? gateway();
  const dependencies = {
    options: {
      appointmentModuleEnabled: true,
      clinicalGateway,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "staff-1",
          roleAssignments: [
            {
              role: "NURSE",
              tenantId: "ten-a",
              clinicId: "cli-a",
              active: true,
            },
          ],
          clinicMemberships: [
            { tenantId: "ten-a", clinicId: "cli-a", active: true },
          ],
          clinicalQualifications: [],
        }),
      },
      patientConfirmationGate: {
        withAuditTransaction:
          undefined as PatientConfirmationGate["withAuditTransaction"],
        issue: vi.fn(),
        bindToEncounter: vi.fn(),
        attachBoundEncounter: vi.fn(),
        findBoundEncounter: vi.fn(),
        bindToAppointment,
        attachBoundAppointment,
      },
      patientConfirmationAuditRepository: {
        recordConfirmation: vi.fn(),
        recordEncounterBinding: vi.fn(),
        recordAppointmentBinding,
      },
      appointmentAuditRepository: { append: auditAppend },
      now: () => new Date("2026-09-12T00:00:00.000Z"),
    },
    bindToAppointment,
    attachBoundAppointment,
    recordAppointmentBinding,
    auditAppend,
    clinicalGateway,
  };
  dependencies.options.patientConfirmationGate.withAuditTransaction = async (
    work,
  ) =>
    work(
      dependencies.options.patientConfirmationGate,
      dependencies.options.patientConfirmationAuditRepository,
    );
  return dependencies;
}

const headers = {
  "x-tenant-id": "ten-a",
  "x-clinic-id": "cli-a",
  "idempotency-key": "appointment-request-1",
};

describe("appointment routes", () => {
  it("keeps the optional module disabled by default", async () => {
    const app = buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/appointments?date=2026-09-12",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("APPOINTMENT_MODULE_DISABLED");
    await app.close();
  });

  it("creates a scoped booked Appointment only after patient confirmation", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/appointments",
      headers,
      payload: {
        patientId: "patient-1",
        confirmationId: "0181a181-0181-4181-8181-0181a1810009",
        scheduledStart: "2026-09-12T17:00:00+08:00",
        durationMinutes: 30,
        reasonCode: "FOLLOW_UP",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.appointment).toMatchObject({
      id: "appointment-1",
      status: "booked",
    });
    expect(deps.bindToAppointment).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-1",
        appointmentIdempotencyKey: "appointment-request-1",
      }),
    );
    expect(deps.recordAppointmentBinding).toHaveBeenCalledOnce();
    expect(deps.attachBoundAppointment).toHaveBeenCalledWith(
      expect.objectContaining({ appointmentId: "appointment-1" }),
    );
    expect(deps.auditAppend).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "APPOINTMENT_CREATE",
        outcome: "SUCCEEDED",
      }),
    );
    await app.close();
  });

  it("fails closed before the write when appointment audit is unavailable", async () => {
    const createAppointment = vi.fn().mockResolvedValue(booked);
    const deps = dependencies({
      gateway: gateway({ createAppointment }),
      auditAppend: vi.fn().mockRejectedValue(new Error("audit unavailable")),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/appointments",
      headers,
      payload: {
        patientId: "patient-1",
        confirmationId: "0181a181-0181-4181-8181-0181a1810009",
        scheduledStart: "2026-09-12T17:00:00+08:00",
        durationMinutes: 30,
        reasonCode: "FOLLOW_UP",
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("APPOINTMENT_AUDIT_FAILED");
    expect(createAppointment).not.toHaveBeenCalled();
    await app.close();
  });

  it("denies a caller whose trusted role does not match the requested scope", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "GET",
      url: "/v1/appointments?date=2026-09-12",
      headers: { ...headers, "x-clinic-id": "cli-other" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("APPOINTMENT_ACCESS_FORBIDDEN");
    expect(deps.clinicalGateway.listAppointments).not.toHaveBeenCalled();
    await app.close();
  });

  it("marks a booked Appointment arrived with an expected version", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/appointments/appointment-1/arrive",
      headers,
      payload: { expectedVersion: "1" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.appointment.status).toBe("arrived");
    expect(deps.clinicalGateway.transitionAppointment).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentId: "appointment-1",
        expectedVersion: "1",
        targetStatus: "arrived",
      }),
    );
    await app.close();
  });
});
