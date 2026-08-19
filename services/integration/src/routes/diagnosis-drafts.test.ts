import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { DiagnosisDraftRepository } from "../ports/diagnosis-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const encounter = {
  id: "encounter-1",
  patientId: "patient-derived",
  status: "in-progress" as const,
  startedAt: "2026-08-19T00:00:00.000Z",
};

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

function repository(): DiagnosisDraftRepository {
  return {
    findDraft: vi.fn(async () => undefined),
    saveDraft: vi.fn(async (input) => ({
      id: "diagnosis-draft-1",
      encounterId: input.encounterId,
      patientId: input.patientId,
      status: "draft",
      version: 1,
      authorId: input.authorId,
      display: input.draft.display,
      ...(input.draft.code ? { code: input.draft.code } : {}),
      ...(input.draft.codingSystem
        ? { codingSystem: input.draft.codingSystem }
        : {}),
      ...(input.draft.comment ? { comment: input.draft.comment } : {}),
      updatedAt: "2026-08-19T00:00:00.000Z",
    })),
  };
}

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "diagnosis-route-test",
};

describe("diagnosis draft API", () => {
  it("derives the patient from the authorized Encounter and returns a blocked formal confirmation gate", async () => {
    const diagnosisRepository = repository();
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      diagnosisDraftRepository: diagnosisRepository,
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/diagnosis-draft",
      headers,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("diagnosis-route-test");
    expect(response.json()).toMatchObject({
      data: {
        diagnosis: null,
        formalConfirmation: {
          state: "FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED",
        },
      },
    });
    expect(diagnosisRepository.findDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-derived",
        encounterId: "encounter-1",
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      }),
    );
  });

  it("saves a draft without accepting a client supplied patient, confirmation status, or final status", async () => {
    const diagnosisRepository = repository();
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      diagnosisDraftRepository: diagnosisRepository,
      principalResolver: clinician,
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/diagnosis-draft",
      headers: { ...headers, "idempotency-key": "diagnosis-save-1" },
      payload: {
        display: "急性上呼吸道感染",
        patientId: "client-override-patient",
        confirmed: true,
        status: "final",
      },
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        diagnosis: {
          status: "draft",
          patientId: "patient-derived",
          display: "急性上呼吸道感染",
        },
        formalConfirmation: {
          state: "FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED",
        },
      },
    });
    expect(diagnosisRepository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-derived",
        draft: { display: "急性上呼吸道感染" },
      }),
    );
  });

  it("rejects malformed, empty, and incompletely coded draft input", async () => {
    const app = buildApp({
      clinicalGateway: clinicalGateway(),
      diagnosisDraftRepository: repository(),
      principalResolver: clinician,
    });

    const empty = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/diagnosis-draft",
      headers: { ...headers, "idempotency-key": "diagnosis-empty" },
      payload: { display: " " },
    });
    const incompleteCode = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-1/diagnosis-draft",
      headers: { ...headers, "idempotency-key": "diagnosis-code" },
      payload: { display: "未编码诊断", code: "X-1" },
    });
    const invalidEncounter = await app.inject({
      method: "GET",
      url: "/v1/encounters/not valid/diagnosis-draft",
      headers,
    });
    await app.close();

    expect(empty.statusCode).toBe(400);
    expect(incompleteCode.statusCode).toBe(400);
    expect(invalidEncounter.statusCode).toBe(400);
  });

  it("rejects non-clinician, wrong tenant, wrong clinic, and unauthorized Encounter access", async () => {
    const wrongRole = buildApp({
      clinicalGateway: clinicalGateway(),
      diagnosisDraftRepository: repository(),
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
      diagnosisDraftRepository: repository(),
      principalResolver: {
        resolve: async () => ({
          ...(await clinician.resolve({} as never))!,
          tenantId: "tenant-b",
        }),
      },
    });
    const wrongClinic = buildApp({
      clinicalGateway: clinicalGateway(),
      diagnosisDraftRepository: repository(),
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
      diagnosisDraftRepository: repository(),
      principalResolver: clinician,
    });

    const responses = await Promise.all([
      wrongRole.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/diagnosis-draft",
        headers,
      }),
      wrongTenant.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/diagnosis-draft",
        headers,
      }),
      wrongClinic.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/diagnosis-draft",
        headers,
      }),
      forbiddenEncounter.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1/diagnosis-draft",
        headers,
      }),
    ]);
    await Promise.all([
      wrongRole.close(),
      wrongTenant.close(),
      wrongClinic.close(),
      forbiddenEncounter.close(),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([
      403, 403, 403, 404,
    ]);
    expect(responses[0]?.json()).toMatchObject({
      error: { code: "CLINICIAN_ROLE_REQUIRED" },
    });
    expect(responses[1]?.json()).toMatchObject({
      error: { code: "CLINICAL_SCOPE_FORBIDDEN" },
    });
    expect(responses[2]?.json()).toMatchObject({
      error: { code: "CLINICAL_SCOPE_FORBIDDEN" },
    });
    expect(responses[3]?.json()).toMatchObject({
      error: { code: "CLINICAL_ENCOUNTER_NOT_FOUND" },
    });
  });
});
