import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const encounter = {
  id: "encounter-1",
  patientId: "patient-derived",
  status: "in-progress" as const,
  startedAt: "2026-08-19T00:00:00.000Z",
};

const items = [
  {
    id: "item-1",
    medicationName: "合成药品 A",
    dose: 1,
    doseUnit: "tablet" as const,
    frequency: "TWICE_DAILY" as const,
    quantity: 10,
  },
];

const clinician: PrincipalResolver = {
  resolve: async () => ({
    id: "clinician-1",
    roles: ["CLINICIAN"],
    tenantId: "tenant-a",
    clinicIds: ["clinic-a"],
  }),
};

function clinicalGateway(): ClinicalGateway {
  return {
    checkReady: async () => undefined,
    searchPatientCandidates: async () => [],
    registerPatient: async () => {
      throw new Error("Not used");
    },
    startEncounter: async () => {
      throw new Error("Not used");
    },
    getEncounter: async () => encounter,
    getDoctorWorkspace: async () => {
      throw new Error("Not used");
    },
  };
}

function repository(): PrescriptionDraftRepository {
  return {
    findDraft: vi.fn(async () => undefined),
    saveDraft: vi.fn(async (input) => ({
      id: "prescription-draft-1",
      encounterId: input.encounterId,
      patientId: input.patientId,
      status: "draft" as const,
      version: 1,
      authorId: input.authorId,
      items: input.draft.items,
      updatedAt: "2026-08-19T00:00:00.000Z",
    })),
  };
}

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "prescription-route-test",
};

describe("prescription draft API", () => {
  it("derives patient from the authorized Encounter, returns explicit unavailable checks, and keeps formal signing blocked", async () => {
    const prescriptionDraftRepository = repository();
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository,
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/prescription-draft",
      headers,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe(
      "prescription-route-test",
    );
    expect(response.json()).toMatchObject({
      data: {
        prescription: null,
        safety: {
          notAvailableChecks: expect.arrayContaining([
            expect.objectContaining({ code: "ALLERGY_CHECK_NOT_AVAILABLE" }),
            expect.objectContaining({
              code: "DRUG_INTERACTION_CHECK_NOT_AVAILABLE",
            }),
          ]),
        },
        formalSigning: {
          state: "FORMAL_PRESCRIPTION_SIGNING_BLOCKED",
        },
      },
    });
    expect(prescriptionDraftRepository.findDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-derived",
        encounterId: "encounter-1",
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      }),
    );
  });

  it("saves only a draft, derives patient server-side, returns safety blockers, and never returns signed state", async () => {
    const prescriptionDraftRepository = repository();
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository,
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/prescription-draft",
      headers: { ...headers, "idempotency-key": "prescription-save-1" },
      payload: {
        items: [{ id: "item-1", medicationName: "合成药品 A" }],
        patientId: "client-override-patient",
        status: "signed",
        formalSigning: true,
      },
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        prescription: {
          status: "draft",
          patientId: "patient-derived",
        },
        safety: {
          blockingFindings: expect.arrayContaining([
            expect.objectContaining({ code: "MISSING_DOSE" }),
            expect.objectContaining({ code: "MISSING_FREQUENCY" }),
          ]),
        },
        formalSigning: {
          state: "FORMAL_PRESCRIPTION_SIGNING_BLOCKED",
          reasons: expect.arrayContaining(["SAFETY_BLOCKERS_PRESENT"]),
        },
      },
    });
    expect(prescriptionDraftRepository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-derived",
        draft: { items: [{ id: "item-1", medicationName: "合成药品 A" }] },
      }),
    );
  });

  it("rejects malformed structured fields, incomplete coding pairs, and invalid encounters", async () => {
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository: repository(),
      principalResolver: clinician,
    });

    const emptyItems = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/prescription-draft",
      headers: { ...headers, "idempotency-key": "prescription-empty" },
      payload: { items: [] },
    });
    const incompleteCoding = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/prescription-draft",
      headers: { ...headers, "idempotency-key": "prescription-code" },
      payload: { items: [{ ...items[0], medicationCode: "ABC" }] },
    });
    const invalidFrequency = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/prescription-draft",
      headers: { ...headers, "idempotency-key": "prescription-frequency" },
      payload: { items: [{ ...items[0], frequency: "guess" }] },
    });
    const invalidEncounter = await app.inject({
      method: "GET",
      url: "/v1/encounters/not valid/prescription-draft",
      headers,
    });
    await app.close();

    expect([
      emptyItems.statusCode,
      incompleteCoding.statusCode,
      invalidFrequency.statusCode,
      invalidEncounter.statusCode,
    ]).toEqual([400, 400, 400, 400]);
  });

  it("rejects unauthenticated configuration, wrong role, wrong tenant, wrong clinic, and unauthorized encounter", async () => {
    const unconfigured = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository: repository(),
    });
    const wrongRole = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository: repository(),
      principalResolver: {
        resolve: async () => ({
          id: "staff-1",
          roles: ["RECEPTION"],
          tenantId: "tenant-a",
          clinicIds: ["clinic-a"],
        }),
      },
    });
    const wrongTenant = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository: repository(),
      principalResolver: {
        resolve: async () => ({
          ...(await clinician.resolve({} as never))!,
          tenantId: "tenant-b",
        }),
      },
    });
    const wrongClinic = buildApp({
      clinicalGateway: clinicalGateway(),
      prescriptionDraftRepository: repository(),
      principalResolver: {
        resolve: async () => ({
          ...(await clinician.resolve({} as never))!,
          clinicIds: ["clinic-b"],
        }),
      },
    });
    const forbiddenEncounterGateway = clinicalGateway();
    forbiddenEncounterGateway.getEncounter = async () => {
      throw new AppError(
        404,
        "CLINICAL_ENCOUNTER_NOT_FOUND",
        "未找到接诊。",
        false,
      );
    };
    const forbiddenEncounter = buildApp({
      clinicalGateway: forbiddenEncounterGateway,
      prescriptionDraftRepository: repository(),
      principalResolver: clinician,
    });

    const responses = await Promise.all([
      unconfigured.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/prescription-draft",
        headers,
      }),
      wrongRole.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/prescription-draft",
        headers,
      }),
      wrongTenant.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/prescription-draft",
        headers,
      }),
      wrongClinic.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/prescription-draft",
        headers,
      }),
      forbiddenEncounter.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/prescription-draft",
        headers,
      }),
    ]);
    await Promise.all([
      unconfigured.close(),
      wrongRole.close(),
      wrongTenant.close(),
      wrongClinic.close(),
      forbiddenEncounter.close(),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([
      503, 403, 403, 403, 404,
    ]);
    expect(responses[0]?.json()).toMatchObject({
      error: { code: "CLINICAL_IDENTITY_UNCONFIGURED" },
    });
  });
});
