import { describe, expect, it } from "vitest";
import { LocalTestClinicalGateway } from "./local-test-clinical-gateway.js";
import { parseEnvironment } from "../../config.js";

const context = { tenantId: "tenant-test", clinicId: "clinic-test" };

describe("LocalTestClinicalGateway", () => {
  it("is deterministic and serves the synthetic patient and encounter", async () => {
    const gateway = new LocalTestClinicalGateway("tenant-test", "clinic-test");

    await expect(gateway.checkReady()).resolves.toBeUndefined();
    await expect(
      gateway.searchPatientCandidates(context, {
        patientNumber: "patient-number-test",
      }),
    ).resolves.toMatchObject([{ id: "patient-test", requiresHumanConfirmation: true }]);
    await expect(gateway.getEncounter(context, "encounter-test")).resolves.toMatchObject({
      id: "encounter-test",
      patientId: "patient-test",
    });
    await expect(gateway.getDoctorWorkspace(context, "encounter-test")).resolves.toMatchObject({
      clinicId: "clinic-test",
      patient: { id: "patient-test", identityConfirmation: "not-recorded" },
    });
  });

  it.each([
    [{ tenantId: "wrong-tenant", clinicId: "clinic-test" }],
    [{ tenantId: "tenant-test", clinicId: "wrong-clinic" }],
  ])("rejects an out-of-scope request: %j", async (wrongContext) => {
    const gateway = new LocalTestClinicalGateway("tenant-test", "clinic-test");
    await expect(gateway.getEncounter(wrongContext, "encounter-test")).rejects.toMatchObject({
      code: "CLINICAL_RESOURCE_NOT_FOUND",
      statusCode: 404,
    });
  });

  it("rejects an unknown patient and encounter", async () => {
    const gateway = new LocalTestClinicalGateway("tenant-test", "clinic-test");
    await expect(gateway.startEncounter(context, "patient-other", "idempotency-test")).rejects.toMatchObject({
      code: "CLINICAL_RESOURCE_NOT_FOUND",
    });
    await expect(gateway.getEncounter(context, "encounter-other")).rejects.toMatchObject({
      code: "CLINICAL_RESOURCE_NOT_FOUND",
    });
  });
});

describe("test gateway configuration", () => {
  it("is off by default", () => {
    expect(parseEnvironment({}).DEVELOPMENT_TEST_CLINICAL_GATEWAY).toBe(false);
  });

  it("requires development clinical writes when explicitly enabled", () => {
    expect(() =>
      parseEnvironment({
        DEVELOPMENT_TEST_CLINICAL_GATEWAY: "true",
        DEVELOPMENT_CLINICAL_WRITES: "false",
      }),
    ).toThrow(/requires DEVELOPMENT_CLINICAL_WRITES/);
  });

  it("cannot be enabled in production", () => {
    expect(() =>
      parseEnvironment({
        NODE_ENV: "production",
        DEVELOPMENT_TEST_CLINICAL_GATEWAY: "true",
        DEVELOPMENT_CLINICAL_WRITES: "true",
        DATABASE_URL: "postgres://test:test@127.0.0.1:5432/test",
        DEVELOPMENT_CLINICIAN_ID: "clinician-test",
        DEVELOPMENT_TENANT_ID: "tenant-test",
        DEVELOPMENT_CLINIC_ID: "clinic-test",
      }),
    ).toThrow(/forbidden in production/);
  });
});
