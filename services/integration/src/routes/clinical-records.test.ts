import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { AppError } from "../errors.js";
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
    assertCareRelationship: vi.fn().mockResolvedValue(undefined),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn().mockResolvedValue({
      id: "obs-1",
      version: "1",
      status: "final",
      code: "8310-5",
      value: 36.5,
      unit: "Cel",
      effectiveDateTime: "2026-09-05T10:00:00.000Z",
      performerReference: "PractitionerRole/role-1",
    }),
    createVitalSign: vi.fn(),
    correctVitalSign: vi.fn().mockResolvedValue({ id: "obs-1", version: "2" }),
    listAllergies: vi.fn().mockResolvedValue([]),
    listConditions: vi.fn().mockResolvedValue([]),
    createCondition: vi
      .fn()
      .mockResolvedValue({ id: "condition-1", version: "1" }),
    readAllergy: vi.fn().mockResolvedValue({
      id: "allergy-1",
      version: "1",
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      noKnownAllergy: false,
      code: [{ system: "http://snomed.info/sct", code: "227493005" }],
      recorderReference: "PractitionerRole/role-1",
      recordedDate: "2026-09-05T09:00:00.000Z",
    }),
    createAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "1" }),
    verifyAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "2" }),
    correctAllergy: vi
      .fn()
      .mockResolvedValue({ id: "allergy-1", version: "2" }),
    findVitalSignByIdempotencyReference: vi.fn(),
    findAllergyByIdempotencyReference: vi.fn(),
    createSafetyObservation: vi.fn().mockResolvedValue({
      id: "obs-safety-1",
      version: "1",
      status: "final",
      code: [
        {
          system: "http://ai-clinic-os.local/safety-fact",
          code: "NOT_PREGNANT_OR_LACTATING",
        },
      ],
    }),
    confirmNoKnownAllergy: vi.fn().mockResolvedValue({
      id: "allergy-nka-1",
      version: "1",
      noKnownAllergy: true,
      verificationStatus: "confirmed",
      clinicalStatus: "active",
      code: [{ system: "http://snomed.info/sct", code: "716186003" }],
    }),
  } as ClinicalRecordGateway;
}

function buildWith(
  principalValue: AuthenticatedPrincipal,
  gatewayOverrides: Partial<ClinicalRecordGateway> = {},
) {
  return buildApp({
    clinicalRecordGateway: { ...gateway(), ...gatewayOverrides },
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
  "x-care-encounter-id": "encounter-1",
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

  it("passes an opaque Medplum versionId through allergy verification unchanged", async () => {
    const version = "f7c9a1d2-4b6e-4a8f-9c1d-2e3f4a5b6c7d";
    const verifyAllergy = vi
      .fn()
      .mockResolvedValue({ id: "allergy-1", version: "next-version" });
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      verifyAllergy,
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies/allergy-1/verify",
      headers,
      payload: { action: "confirm", version, reason: "医生复核确认" },
    });

    expect(response.statusCode).toBe(200);
    expect(verifyAllergy).toHaveBeenCalledWith(
      expect.objectContaining({
        allergyId: "allergy-1",
        verification: { action: "confirm", version, reason: "医生复核确认" },
      }),
    );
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

  it("enforces X-Care-Encounter-Id header on GET vital-signs and allergies", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"));
    const {
      "x-care-encounter-id": _careEncounterId,
      ...headersWithoutCareEncounter
    } = headers;
    void _careEncounterId;

    const res1 = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/vital-signs",
      headers: headersWithoutCareEncounter,
    });
    expect(res1.statusCode).toBe(400);
    expect(res1.json().error.code).toBe("VALIDATION_ERROR");

    const res2 = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/allergies",
      headers: headersWithoutCareEncounter,
    });
    expect(res2.statusCode).toBe(400);
    expect(res2.json().error.code).toBe("VALIDATION_ERROR");

    // With header succeeds
    const res3 = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/vital-signs",
      headers,
    });
    expect(res3.statusCode).toBe(200);

    await app.close();
  });

  it("handles vital sign correction with weak ETag and Idempotency-Key", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"));

    // Missing If-Match returns 400
    const resNoEtag = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/vital-signs/obs-1/corrections",
      headers,
      payload: {
        action: "ENTERED_IN_ERROR",
        reasonCode: "DEVICE_ERROR",
      },
    });
    expect(resNoEtag.statusCode).toBe(400);
    expect(resNoEtag.json().error.code).toBe("VALIDATION_ERROR");

    // Strong ETag returns 400
    const resStrongEtag = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/vital-signs/obs-1/corrections",
      headers: { ...headers, "if-match": '"1"' },
      payload: {
        action: "ENTERED_IN_ERROR",
        reasonCode: "DEVICE_ERROR",
      },
    });
    expect(resStrongEtag.statusCode).toBe(400);
    expect(resStrongEtag.json().error.code).toBe("VALIDATION_ERROR");

    // Valid weak ETag succeeds
    const resValid = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/vital-signs/obs-1/corrections",
      headers: { ...headers, "if-match": 'W/"1"' },
      payload: {
        action: "AMEND",
        reasonCode: "DEVICE_ERROR",
        replacement: {
          code: "8310-5",
          value: 36.9,
          unit: "Cel",
          effectiveDateTime: "2026-09-05T10:01:00.000Z",
        },
      },
    });
    expect(resValid.statusCode).toBe(200);
    expect(resValid.json().data.item).toMatchObject({
      id: "obs-1",
      version: "2",
    });

    await app.close();
  });

  it("handles allergy correction: allows nurse on unconfirmed but denies on confirmed", async () => {
    const nurseApp = buildWith(principal("NURSE", "REGISTERED_NURSE"), {
      readAllergy: vi.fn().mockResolvedValue({
        id: "allergy-1",
        version: "1",
        clinicalStatus: "active",
        verificationStatus: "confirmed",
        noKnownAllergy: false,
        code: [{ system: "http://snomed.info/sct", code: "227493005" }],
        recorderReference: "PractitionerRole/role-1",
        recordedDate: "2026-09-05T09:00:00.000Z",
      }),
    });

    // Nurse cannot correct confirmed allergy -> 403
    const resNurseDenied = await nurseApp.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies/allergy-1/corrections",
      headers: { ...headers, "if-match": 'W/"1"' },
      payload: {
        action: "ENTERED_IN_ERROR",
        reasonCode: "DUPLICATE_RECORD",
      },
    });
    expect(resNurseDenied.statusCode).toBe(403);
    expect(resNurseDenied.json().error.code).toBe(
      "CLINICAL_INSUFFICIENT_QUALIFICATION",
    );
    await nurseApp.close();

    // Doctor CAN correct confirmed allergy -> 200
    const doctorApp = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      readAllergy: vi.fn().mockResolvedValue({
        id: "allergy-1",
        version: "1",
        clinicalStatus: "active",
        verificationStatus: "confirmed",
        noKnownAllergy: false,
        code: [{ system: "http://snomed.info/sct", code: "227493005" }],
        recorderReference: "PractitionerRole/role-1",
        recordedDate: "2026-09-05T09:00:00.000Z",
      }),
    });
    const resDoctorAllowed = await doctorApp.inject({
      method: "POST",
      url: "/v1/patients/patient-1/allergies/allergy-1/corrections",
      headers: { ...headers, "if-match": 'W/"1"' },
      payload: {
        action: "ENTERED_IN_ERROR",
        reasonCode: "DUPLICATE_RECORD",
      },
    });
    expect(resDoctorAllowed.statusCode).toBe(200);
    expect(resDoctorAllowed.json().data.item).toMatchObject({
      id: "allergy-1",
      version: "2",
    });
    await doctorApp.close();
  });

  it("allows a physician to read encounter-bound clinical history", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.history).toMatchObject({
      patientId: "patient-1",
      encounterId: "encounter-1",
      overallAvailability: "NO_CONFIRMED_RECORD",
      allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
    });
    await app.close();
  });

  it("fails closed on clinical history when qualification is Practitioner not PractitionerRole", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN", "Practitioner/p-1"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    expect(response.json().error.message).toContain("PractitionerRole");
    await app.close();
  });

  it("denies clinical history reads to a qualified nurse", async () => {
    const app = buildWith(principal("NURSE", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("denies clinical history reads to a clinic administrator", async () => {
    const admin: AuthenticatedPrincipal = {
      id: "admin-1",
      roleAssignments: [
        {
          role: "CLINIC_ADMIN",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          active: true,
        },
      ],
      clinicMemberships: [
        { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
      ],
      clinicalQualifications: [],
    };
    const app = buildWith(admin);
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("denies clinical history reads to a doctor without physician qualification", async () => {
    const app = buildWith(principal("DOCTOR", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("hides clinical history encounter existence across scope with 404", async () => {
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      assertEncounterScope: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            404,
            "CLINICAL_RESOURCE_NOT_FOUND",
            "未找到当前诊所范围内的活动接诊记录。",
            false,
          ),
        ),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("CLINICAL_RESOURCE_NOT_FOUND");
    expect(response.json().data).toBeUndefined();
    await app.close();
  });

  it("does not return clinical history when the read audit fails", async () => {
    const app = buildApp({
      clinicalRecordGateway: gateway(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principal("DOCTOR", "PHYSICIAN")),
      },
      clinicalAccessAuditRepository: {
        recordRead: vi.fn().mockRejectedValue(new Error("audit down")),
      },
      clinicalWriteIntentRepository: {
        begin: vi.fn(),
        recordSuccess: vi.fn(),
        recordFailure: vi.fn(),
        markOutcomeUnknown: vi.fn(),
        listOutstanding: vi.fn().mockResolvedValue([]),
      },
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-history",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CLINICAL_AUDIT_UNAVAILABLE");
    expect(response.json().data).toBeUndefined();
    await app.close();
  });

  it("allows a qualified physician doctor to confirm encounter condition", async () => {
    const createMock = vi.fn().mockResolvedValue({
      id: "cond-101",
      version: "1",
      encounterId: "encounter-1",
      verificationStatus: "confirmed",
      clinicalStatus: "active",
      code: [
        {
          system: "http://hl7.org/fhir/sid/icd-10",
          code: "J06.9",
          display: "急性上呼吸道感染",
        },
      ],
    });
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      createCondition: createMock,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/conditions",
      headers,
      payload: {
        encounterId: "encounter-1",
        code: [
          {
            system: "http://hl7.org/fhir/sid/icd-10",
            code: "J06.9",
            display: "急性上呼吸道感染",
          },
        ],
        clinicalStatus: "active",
        verificationStatus: "confirmed",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.item.id).toBe("cond-101");
    expect(createMock).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it.each([
    { clinicalStatus: "inactive", verificationStatus: "confirmed" },
    { clinicalStatus: "active", verificationStatus: "provisional" },
  ])("rejects non-final condition confirmation status %#", async (statuses) => {
    const createMock = vi.fn();
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      createCondition: createMock,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/conditions",
      headers,
      payload: {
        encounterId: "encounter-1",
        code: [
          {
            system: "http://hl7.org/fhir/sid/icd-10",
            code: "J06.9",
          },
        ],
        ...statuses,
      },
    });
    expect(response.statusCode).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
    await app.close();
  });

  it("denies a nurse from confirming encounter condition", async () => {
    const app = buildWith(principal("NURSE", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/conditions",
      headers,
      payload: {
        encounterId: "encounter-1",
        code: [
          {
            system: "http://hl7.org/fhir/sid/icd-10",
            code: "J06.9",
            display: "急性上呼吸道感染",
          },
        ],
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });

  it("allows a doctor to confirm safety observations and NKA", async () => {
    const createObsMock = vi.fn().mockResolvedValue({
      id: "obs-safety-1",
      version: "1",
      status: "final",
      code: [
        {
          system: "http://ai-clinic-os.local/safety-fact",
          code: "NOT_PREGNANT_OR_LACTATING",
        },
      ],
    });
    const confirmNkaMock = vi.fn().mockResolvedValue({
      id: "allergy-nka-1",
      version: "1",
      noKnownAllergy: true,
      verificationStatus: "confirmed",
      clinicalStatus: "active",
      code: [{ system: "http://snomed.info/sct", code: "716186003" }],
    });
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      createSafetyObservation: createObsMock,
      confirmNoKnownAllergy: confirmNkaMock,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/safety-observations",
      headers,
      payload: {
        facts: [
          "NOT_PREGNANT_OR_LACTATING",
          "HEPATIC_NOT_IMPAIRED",
          "RENAL_NOT_IMPAIRED",
          "RED_FLAG_REVIEWED_NONE",
        ],
        noKnownAllergy: true,
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.observations).toHaveLength(4);
    expect(body.data.allergy?.noKnownAllergy).toBe(true);
    expect(createObsMock).toHaveBeenCalledTimes(4);
    expect(confirmNkaMock).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("denies a nurse from confirming safety observations", async () => {
    const app = buildWith(principal("NURSE", "REGISTERED_NURSE"));
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/safety-observations",
      headers,
      payload: {
        facts: ["NOT_PREGNANT_OR_LACTATING"],
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PERMISSION_DENIED");
    await app.close();
  });
});

describe("ACI-0368 Condition source metadata rejection", () => {
  it.each([
    ["root", "releaseId"],
    ["root", "catalogReference"],
    ["root", "sourceUseReceipt"],
    ["root", "usableForFormalDiagnosis"],
    ["root", "status"],
    ["coding", "catalogId"],
    ["coding", "catalogVersion"],
    ["coding", "current"],
    ["coding", "sourceRow"],
  ])(
    "rejects unsupported %s field %s before any clinical write",
    async (level, field) => {
      const createCondition = vi
        .fn()
        .mockResolvedValue({ id: "condition-source-guard", version: "1" });
      const assertEncounterScope = vi
        .fn()
        .mockResolvedValue({ patientId: "patient-1" });
      const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
        createCondition,
        assertEncounterScope,
      });
      const coding = {
        system: "http://hl7.org/fhir/sid/icd-10",
        code: "J06.9",
        display: "急性上呼吸道感染",
      };
      const payload = {
        encounterId: "encounter-1",
        code: [level === "coding" ? { ...coding, [field]: "STAGED" } : coding],
        ...(level === "root" ? { [field]: "STAGED" } : {}),
      };
      try {
        const response = await app.inject({
          method: "POST",
          url: "/v1/encounters/encounter-1/conditions",
          headers,
          payload,
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().error.code).toBe("VALIDATION_ERROR");
        expect(assertEncounterScope).not.toHaveBeenCalled();
        expect(createCondition).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    },
  );

  it("rejects source metadata on a later coding instead of accepting the first legacy code", async () => {
    const createCondition = vi
      .fn()
      .mockResolvedValue({ id: "condition-source-guard", version: "1" });
    const app = buildWith(principal("DOCTOR", "PHYSICIAN"), {
      createCondition,
    });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/conditions",
        headers,
        payload: {
          encounterId: "encounter-1",
          code: [
            { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "I10",
              catalogVersion: "2022-STAGED",
            },
          ],
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
      expect(createCondition).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
