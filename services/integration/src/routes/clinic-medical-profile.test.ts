import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryClinicMedicalProfileRepository } from "../adapters/construction/in-memory-clinic-medical-profile-repository.js";
import { InMemoryPlatformClinicRegistry } from "../adapters/construction/in-memory-platform-clinic-registry.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "clinic-medical-profile-1",
};

function platformAdminPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "platform-admin-1",
    roleAssignments: [{ role: "PLATFORM_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function doctorPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
}

function resolverFor(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

async function provisionClinic(app: ReturnType<typeof buildApp>) {
  const created = await app.inject({
    method: "POST",
    url: "/v1/platform-admin/tenants",
    headers: { ...headers, "idempotency-key": "create-medical-profile-clinic" },
    payload: {
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      tenantDisplayName: "合成租户",
      clinicDisplayName: "合成诊所",
      timezone: "Asia/Shanghai",
    },
  });
  expect(created.statusCode).toBe(200);
}

describe("clinic medical profile routes", () => {
  it("returns the unconfigured ICD-10 banner before a platform admin assigns a type", async () => {
    const app = buildApp({
      principalResolver: resolverFor(doctorPrincipal()),
      clinicMedicalProfileRepository: new InMemoryClinicMedicalProfileRepository(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/clinic/medical-profile",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.profile).toMatchObject({
      configured: false,
      medicineType: null,
      diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
    });
    expect(response.json().data.profile.unconfiguredBanner).toContain(
      "医学类型未配置",
    );
  });

  it("lets a platform admin assign a frozen western preset and rejects clinic staff writes", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    const registry = new InMemoryPlatformClinicRegistry();
    const adminApp = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(adminApp);
    await provisionClinic(adminApp);

    const assigned = await adminApp.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-1" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data.profile).toMatchObject({
      configured: true,
      medicineType: "WESTERN",
      knowledgeProfileId: "clinic.p0.western-default.v1",
      rxModes: ["WESTERN_RX", "TCM_PATENT_RX"],
    });
    expect(assigned.json().data.profile.safetyRulePacks).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packId: "clinic.p0.cross-check" }),
      ]),
    );
    expect(repository.audits[0]?.eventType).toBe(
      "CLINIC_MEDICAL_PROFILE_UPDATED",
    );

    const replayed = await adminApp.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-1" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(replayed.statusCode).toBe(200);
    expect(replayed.json().data.replayed).toBe(true);

    const doctorApp = buildApp({
      principalResolver: resolverFor(doctorPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(doctorApp);
    const forbidden = await doctorApp.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "doctor-cannot-write" },
      payload: { medicineType: "TCM", expectedVersion: 1 },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe("PLATFORM_ADMIN_ACCESS_FORBIDDEN");

    const read = await doctorApp.inject({
      method: "GET",
      url: "/v1/clinic/medical-profile",
      headers,
    });
    expect(read.statusCode).toBe(200);
    expect(read.json().data.profile.medicineType).toBe("WESTERN");
  });

  it("does not persist when audit cannot be written and keeps tcm-core unsigned", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.failAudit = true;
    const registry = new InMemoryPlatformClinicRegistry();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(app);
    await provisionClinic(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-tcm-fail" },
      payload: { medicineType: "TCM", expectedVersion: 0 },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_AUDIT_FAILED",
    );
    expect(
      await repository.find({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).toBeNull();
  });

  it("rejects client-invented rx_modes JSON on the write body", async () => {
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: new InMemoryClinicMedicalProfileRepository(),
      platformClinicRegistry: new InMemoryPlatformClinicRegistry(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "invent-packs" },
      payload: {
        medicineType: "WESTERN",
        expectedVersion: 0,
        rxModes: ["WESTERN_RX", "ACUPUNCTURE"],
        safetyRulePacks: ["clinic.p0.cross-check"],
      },
    });
    expect(response.statusCode).toBe(400);
  });
});
