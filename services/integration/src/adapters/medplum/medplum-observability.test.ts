import { describe, expect, it, vi } from "vitest";
import {
  MedplumClinicalGateway,
  type MedplumTransport,
} from "./medplum-clinical-gateway.js";

const context = { tenantId: "tenant-synthetic", clinicId: "clinic-synthetic" };

function transport(
  overrides: Partial<MedplumTransport> = {},
): MedplumTransport {
  return {
    checkReady: async () => undefined,
    searchPatients: async () => [
      {
        resourceType: "Patient",
        id: "patient-synthetic",
        name: [{ text: "SYNTHETIC_PATIENT_NAME_MUST_NOT_LOG" }],
        telecom: [
          {
            system: "phone",
            value: "SYNTHETIC_PHONE_MUST_NOT_LOG",
          },
        ],
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-synthetic:clinic-synthetic",
            },
          ],
        },
      },
    ],
    searchEncounters: async () => [],
    readPatient: async () => {
      throw new Error("Not used");
    },
    readEncounter: async () => {
      throw new Error("Not used");
    },
    conditionalCreatePatient: async () => {
      throw new Error("Not used");
    },
    conditionalCreateEncounter: async () => {
      throw new Error("Not used");
    },
    ...overrides,
  };
}

describe("Medplum observability hook", () => {
  it("logs successful FHIR operations without raw resources or query values", async () => {
    const info = vi.fn();
    const gateway = new MedplumClinicalGateway(
      transport(),
      "https://ai-clinic.local/patient-number",
    );
    gateway.setOperationalLogger({
      debug: vi.fn(),
      info,
      warn: vi.fn(),
      error: vi.fn(),
    } as never);

    await gateway.searchPatientCandidates(context, {
      name: "SYNTHETIC_PATIENT_NAME_MUST_NOT_LOG",
      phone: "SYNTHETIC_PHONE_MUST_NOT_LOG",
    });

    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "fhir.request.completed",
        resource_type: "Patient",
        operation: "search",
        tenant_id: "tenant-synthetic",
        clinic_id: "clinic-synthetic",
        http_status: 200,
        duration_ms: expect.any(Number),
      }),
      "fhir.request.completed",
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain(
      "SYNTHETIC_PATIENT_NAME_MUST_NOT_LOG",
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain(
      "SYNTHETIC_PHONE_MUST_NOT_LOG",
    );
  });

  it("logs a stable failure code without leaking external error text", async () => {
    const warn = vi.fn();
    const gateway = new MedplumClinicalGateway(
      transport({
        searchPatients: async () => {
          throw new Error("SYNTHETIC_EXTERNAL_FAILURE_MUST_NOT_LOG");
        },
      }),
      "https://ai-clinic.local/patient-number",
    );
    gateway.setOperationalLogger({
      debug: vi.fn(),
      info: vi.fn(),
      warn,
      error: vi.fn(),
    } as never);

    await expect(
      gateway.searchPatientCandidates(context, { name: "any" }),
    ).rejects.toMatchObject({
      code: "CLINICAL_PLATFORM_ERROR",
    });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "fhir.request.failed",
        resource_type: "Patient",
        operation: "search",
        error_code: "FHIR_REQUEST_FAILED",
      }),
      "fhir.request.failed",
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "SYNTHETIC_EXTERNAL_FAILURE_MUST_NOT_LOG",
    );
  });
});
