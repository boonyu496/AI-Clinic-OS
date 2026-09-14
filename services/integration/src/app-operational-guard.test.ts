import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryPlatformClinicRegistry } from "./adapters/construction/in-memory-platform-clinic-registry.js";
import { buildApp } from "./app.js";
import type { ClinicalGateway } from "./ports/clinical-gateway.js";

const apps: ReturnType<typeof buildApp>[] = [];
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("clinic operational write guard", () => {
  it("blocks business writes while a clinic is pending configuration", async () => {
    const registry = new InMemoryPlatformClinicRegistry();
    await registry.createTenantWithPrimaryClinic({
      ...scope,
      tenantDisplayName: "合成租户",
      clinicDisplayName: "合成诊所",
      timezone: "Asia/Shanghai",
      idempotencyKey: "pending-clinic",
      actorId: "platform-admin",
      correlationId: "guard-test",
    });
    const createPatient = vi.fn();
    const app = buildApp({
      platformClinicRegistry: registry,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "doctor-a",
          roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
          clinicMemberships: [{ ...scope, active: true }],
          clinicalQualifications: [
            { type: "PHYSICIAN", ...scope, active: true },
          ],
        }),
      },
      clinicalGateway: {
        createPatient,
      } as unknown as ClinicalGateway,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: {
        "x-tenant-id": scope.tenantId,
        "x-clinic-id": scope.clinicId,
        "idempotency-key": "create-patient-test",
      },
      payload: {},
    });
    expect(response.statusCode).toBe(423);
    expect(response.json().error.code).toBe("CLINIC_NOT_OPERATIONAL");
    expect(createPatient).not.toHaveBeenCalled();
  });
});
