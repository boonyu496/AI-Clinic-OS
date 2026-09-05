import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";

function principal(
  role: "DOCTOR" | "NURSE",
  qualification: "PHYSICIAN" | "REGISTERED_NURSE",
  practitionerReference = "PractitionerRole/role-1",
): AuthenticatedPrincipal {
  return {
    id: `${role.toLowerCase()}-1`,
    roleAssignments: [
      { role, tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicMemberships: [
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicalQualifications: [
      {
        type: qualification,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
        practitionerReference,
      },
    ],
  };
}

function gateway(): ClinicalRecordGateway {
  return {
    assertPatientScope: vi.fn().mockResolvedValue(undefined),
    assertEncounterScope: vi.fn().mockResolvedValue({ patientId: "patient-1" }),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn(),
    listAllergies: vi.fn().mockResolvedValue([]),
    readAllergy: vi.fn(),
    createAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "1" }),
    verifyAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "2" }),
    findVitalSignByIdempotencyReference: vi.fn(),
    findAllergyByIdempotencyReference: vi.fn(),
  } as ClinicalRecordGateway;
}

function buildWith(principalValue: AuthenticatedPrincipal) {
  return buildApp({
    clinicalRecordGateway: gateway(),
    principalResolver: { resolve: vi.fn().mockResolvedValue(principalValue) },
    clinicalAccessAuditRepository: {
      recordRead: vi.fn().mockResolvedValue(undefined),
    },
    clinicalWriteIntentRepository: {
      begin: vi.fn().mockResolvedValue({
        id: "intent-1",
        idempotencyReference: "a".repeat(64),
        isReplay: false,
        status: "PENDING",
      }),
      recordSuccess: vi.fn().mockResolvedValue(undefined),
      recordFailure: vi.fn().mockResolvedValue(undefined),
      markOutcomeUnknown: vi.fn().mockResolvedValue(undefined),
      listOutstanding: vi.fn().mockResolvedValue([]),
    },
  });
}

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "idempotency-123",
};

describe("ACI-0114 clinical record routes", () => {
  it("allows a qualified nurse to record only an unconfirmed allergy", async () => {
    const app = buildWith(principal("NURSE", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies",
      headers,
      payload: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.item).toMatchObject({
      id: "allergy-1",
      version: "1",
    });
    await app.close();
  });

  it("denies allergy verification to a nurse even with a current qualification", async () => {
    const app = buildWith(principal("NURSE", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies/allergy-1/verify",
      headers,
      payload: { action: "confirm", version: "1", reason: "复核" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("fails closed when the principal has no PractitionerRole binding", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN", "Practitioner/p-1"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/allergies",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("denies a doctor role paired only with a registered-nurse qualification", async () => {
    const app = buildWith(principal("DOCTOR", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/vital-signs",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("rejects caller-supplied recorder and verification state before any write", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies",
      headers,
      payload: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
        recorder: "PractitionerRole/forged",
        verificationStatus: "confirmed",
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("VALIDATION_ERROR");
    await app.close();
  });
});
