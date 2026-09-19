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

function platformAdminPrincipal(
  id = "platform-admin-1",
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id,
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
      clinicMedicalProfileRepository:
        new InMemoryClinicMedicalProfileRepository(),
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

  it("lists unsigned unpinned cross-check on INTEGRATED and still rejects client pack JSON", async () => {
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
      headers: { ...headers, "idempotency-key": "assign-integrated-1" },
      payload: { medicineType: "INTEGRATED", expectedVersion: 0 },
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data.profile.safetyRulePacks).toEqual(
      expect.arrayContaining([
        {
          packId: "clinic.p0.cross-check",
          signed: false,
          productionPinned: false,
        },
      ]),
    );
    expect(
      assigned
        .json()
        .data.profile.safetyRulePacks.find(
          (pack: { packId: string }) => pack.packId === "clinic.p0.cross-check",
        ),
    ).toEqual({
      packId: "clinic.p0.cross-check",
      signed: false,
      productionPinned: false,
    });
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

  it("replays an older idempotency key after a later update and does not write again", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    const registry = new InMemoryPlatformClinicRegistry();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(app);
    await provisionClinic(app);
    const first = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-old" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(first.statusCode).toBe(200);
    const second = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-tcm-new" },
      payload: { medicineType: "TCM", expectedVersion: 1 },
    });
    expect(second.statusCode).toBe(200);
    expect(repository.audits).toHaveLength(2);
    const replay = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-old" },
      payload: { medicineType: "WESTERN", expectedVersion: 2 },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.replayed).toBe(true);
    expect(replay.json().data.profile.medicineType).toBe("WESTERN");
    expect(replay.json().data.profile.version).toBe(1);
    expect(repository.audits).toHaveLength(2);
    const current = await repository.find({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
    });
    expect(current?.medicineType).toBe("TCM");
    expect(current?.version).toBe(2);
  });

  it("does not call an unknown commit an audit failure or unsaved write", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.persistUnknownWithoutWrite = true;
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
      headers: { ...headers, "idempotency-key": "assign-unknown-1" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
    );
    expect(response.json().error.message).not.toContain("未保存配置");
    expect(
      await repository.find({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).toBeNull();
    const lookup = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile/operations/assign-unknown-1",
      headers,
    });
    expect(lookup.statusCode).toBe(200);
    expect(lookup.json().data.receipt.status).toBe("OUTCOME_UNKNOWN");
    const retry = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-unknown-1" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(retry.statusCode).toBe(503);
    expect(retry.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
    );
    expect(repository.audits).toHaveLength(0);
  });

  it("rejects client-invented rx_modes JSON on the write body", async () => {
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository:
        new InMemoryClinicMedicalProfileRepository(),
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

  it("rejects a new key or another admin after an unknown clinic-scope write", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.persistUnknownWithoutWrite = true;
    const registry = new InMemoryPlatformClinicRegistry();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(app);
    await provisionClinic(app);
    const unknown = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-unknown-original" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(unknown.statusCode).toBe(503);
    const loaded = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers,
    });
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json().data.pendingWrite).toMatchObject({
      status: "OUTCOME_UNKNOWN",
      idempotencyKey: "assign-unknown-original",
    });
    expect(loaded.json().data.profile.configured).toBe(false);

    for (const payload of [
      { medicineType: "TCM", expectedVersion: 0 },
      { medicineType: "WESTERN", expectedVersion: 0 },
    ]) {
      const blocked = await app.inject({
        method: "PUT",
        url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
        headers: { ...headers, "idempotency-key": "assign-unknown-new" },
        payload,
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().error.code).toBe(
        "CLINIC_MEDICAL_PROFILE_WRITE_PENDING",
      );
      expect(blocked.json().error.message).toContain("assign-unknown-original");
    }

    const otherAdmin = buildApp({
      principalResolver: resolverFor(
        platformAdminPrincipal("platform-admin-2"),
      ),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(otherAdmin);
    const otherWrite = await otherAdmin.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "other-admin-key" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(otherWrite.statusCode).toBe(409);
    expect(otherWrite.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_WRITE_PENDING",
    );
    expect(repository.audits).toHaveLength(0);
    expect(
      await repository.find({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).toBeNull();
  });

  it("still blocks a new key when the unknown receipt cannot be saved", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.persistUnknownWithoutWrite = true;
    repository.failRememberUnknown = true;
    const registry = new InMemoryPlatformClinicRegistry();
    const first = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(first);
    await provisionClinic(first);
    expect(
      (
        await first.inject({
          method: "PUT",
          url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
          headers: { ...headers, "idempotency-key": "assign-unknown-lost" },
          payload: { medicineType: "WESTERN", expectedVersion: 0 },
        })
      ).statusCode,
    ).toBe(503);
    const restarted = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(restarted);
    const blocked = await restarted.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "after-restart" },
      payload: { medicineType: "TCM", expectedVersion: 0 },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_WRITE_PENDING",
    );
    const original = await restarted.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-unknown-lost" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    expect(original.statusCode).toBe(503);
    expect(original.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
    );
    const mismatched = await restarted.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-unknown-lost" },
      payload: { medicineType: "TCM", expectedVersion: 0 },
    });
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json().error.code).toBe(
      "CLINIC_MEDICAL_PROFILE_IDEMPOTENCY_CONFLICT",
    );
  });

  it("does not treat a historical success replay as the current profile", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    const registry = new InMemoryPlatformClinicRegistry();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      clinicMedicalProfileRepository: repository,
      platformClinicRegistry: registry,
    });
    apps.push(app);
    await provisionClinic(app);
    await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-old" },
      payload: { medicineType: "WESTERN", expectedVersion: 0 },
    });
    await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-tcm-new" },
      payload: { medicineType: "TCM", expectedVersion: 1 },
    });
    const replay = await app.inject({
      method: "PUT",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile",
      headers: { ...headers, "idempotency-key": "assign-western-old" },
      payload: { medicineType: "WESTERN", expectedVersion: 2 },
    });
    expect(replay.json().data.historical).toBe(true);
    expect(replay.json().data.profile.medicineType).toBe("WESTERN");
    expect(replay.json().data.currentProfile.medicineType).toBe("TCM");
    expect(replay.json().data.currentProfile.version).toBe(2);
    const lookup = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/tenants/tenant-a/clinics/clinic-a/medical-profile/operations/assign-western-old",
      headers,
    });
    expect(lookup.json().data.historical).toBe(true);
    expect(lookup.json().data.profile.medicineType).toBe("WESTERN");
    expect(lookup.json().data.currentProfile.medicineType).toBe("TCM");
  });
});
