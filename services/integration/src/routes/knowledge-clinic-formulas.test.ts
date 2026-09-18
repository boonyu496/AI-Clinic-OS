import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryClinicMedicalProfileRepository } from "../adapters/construction/in-memory-clinic-medical-profile-repository.js";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicMedicineType } from "../domain/clinic-medical-profile.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "ten_a",
  "x-clinic-id": "cli_a",
  "x-correlation-id": "clinic-formula-1",
};
const HERB_RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const FORMULA_RELEASE_ID = "ffffffff-6666-4666-8666-666666666666";
const FORMULA_AUDIT = "bbbbbbbb-2222-4222-8222-222222222222";
const HERB_ID = "eeeeeeee-5555-4555-8555-555555555555";
const REVIEW_AUDIT = "cccccccc-3333-4333-8333-333333333333";
const PUBLISH_AUDIT = "dddddddd-4444-4444-8444-444444444444";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  id = `${role.toLowerCase()}-1`,
): PrincipalResolver {
  const scope = { tenantId: "ten_a", clinicId: "cli_a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : [],
    }),
  };
}

async function seedMedicineType(
  repository: InMemoryClinicMedicalProfileRepository,
  medicineType: ClinicMedicineType,
) {
  await repository.saveWithAudit({
    clinicExists: true,
    expectedVersion: 0,
    payloadHash: "b".repeat(64),
    record: {
      tenantId: "ten_a",
      clinicId: "cli_a",
      medicineType,
      version: 1,
      lastIdempotencyKey: "seed-medicine-type",
      lastCorrelationId: "seed-medicine-type",
      createdAt: "2026-09-18T00:00:00.000Z",
      updatedAt: "2026-09-18T00:00:00.000Z",
      updatedBy: "platform-admin-1",
    },
    audit: {
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "platform-admin-1",
      actorRole: "PLATFORM_ADMIN",
      eventType: "CLINIC_MEDICAL_PROFILE_UPDATED",
      medicineType,
      version: 1,
      correlationId: "seed-medicine-type",
      resourceHash: "c".repeat(64),
    },
  });
}

async function seedApprovedHerb(
  repository: InMemoryKnowledgeReferenceCatalogRepository,
) {
  await repository.saveStagedRelease({
    release: {
      id: HERB_RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "tcm-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成中药夹具",
      publisher: "synthetic",
      versionLabel: "wp22-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "DRAFT",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      isPatientRecord: false,
    },
    herbs: [
      {
        id: HERB_ID,
        releaseId: HERB_RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        drugType: "TCM_HERB",
        genericName: "合成示范饮片",
        pinyin: null,
        aliases: null,
        nedlCode: "HERB-001",
        tcmCategory: null,
        tcmNature: null,
        tcmFlavor: null,
        tcmMeridians: null,
        tcmToxicity: null,
        dataSource: "TCM_DB_SYNTHETIC",
        reviewStatus: "DRAFT",
        isPatientRecord: false,
      },
    ],
    audit: {
      id: "11111111-1111-4111-8111-111111111111",
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: HERB_RELEASE_ID,
      actorId: "importer@host",
      actorRole: "DOCTOR",
      correlationId: "herb-import",
      datasetId: "tcm-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T00:00:00.000Z",
    },
  });
  await repository.saveReviewedRelease({
    release: {
      id: HERB_RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "tcm-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成中药夹具",
      publisher: "synthetic",
      versionLabel: "wp22-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "APPROVED",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-17T12:00:00.000Z",
      isPatientRecord: false,
    },
    audit: {
      id: REVIEW_AUDIT,
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_APPROVED",
      releaseId: HERB_RELEASE_ID,
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "herb-review",
      datasetId: "tcm-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T12:00:00.000Z",
    },
  });
  await repository.savePublishedRelease({
    release: {
      id: HERB_RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "tcm-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成中药夹具",
      publisher: "synthetic",
      versionLabel: "wp22-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-17T12:00:00.000Z",
      isPatientRecord: false,
    },
    audit: {
      id: PUBLISH_AUDIT,
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
      releaseId: HERB_RELEASE_ID,
      actorId: "doctor-2",
      actorRole: "DOCTOR",
      correlationId: "herb-publish",
      datasetId: "tcm-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T12:05:00.000Z",
    },
  });
}

const formulaPayload = {
  releaseId: FORMULA_RELEASE_ID,
  auditId: FORMULA_AUDIT,
  formulaCode: "CLINIC-COLD",
  formulaName: "本诊所感冒方",
  composition: [{ herbCode: "HERB-001", role: "JUN" }],
};

describe("clinic authored formula routes", () => {
  it("stages a TCM clinic formula as DRAFT and refuses western clinics", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(app);

    const created = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: formulaPayload,
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.release).toMatchObject({
      status: "STAGED",
      reviewStatus: "DRAFT",
      sourceKind: "INTERNAL",
      licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
      isL4: false,
    });
    expect(
      catalog.audits.some(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
      ),
    ).toBe(true);

    const western = new InMemoryClinicMedicalProfileRepository();
    await seedMedicineType(western, "WESTERN");
    const westernApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: western,
    });
    apps.push(westernApp);
    const rejected = await westernApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: {
        ...formulaPayload,
        releaseId: "99999999-9999-4999-8999-999999999999",
        auditId: "88888888-8888-4888-8888-888888888888",
        formulaCode: "CLINIC-WEST",
      },
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED",
    );
  });

  it("rejects nurses, missing herbs, and audit persist failure", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "INTEGRATED");
    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(nurseApp);
    const nurse = await nurseApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: formulaPayload,
    });
    expect(nurse.statusCode).toBe(403);

    const missingHerbApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(missingHerbApp);
    const missingHerb = await missingHerbApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: {
        ...formulaPayload,
        releaseId: "12121212-1212-4121-8121-121212121212",
        auditId: "13131313-1313-4131-8131-131313131313",
        formulaCode: "CLINIC-MISS",
        composition: [{ herbCode: "HERB-MISSING", role: "JUN" }],
      },
    });
    expect(missingHerb.statusCode).toBe(409);
    expect(missingHerb.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
    );

    catalog.failNextSuccessAudit = true;
    const auditApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(auditApp);
    const auditFailed = await auditApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: {
        ...formulaPayload,
        releaseId: "14141414-1414-4141-8141-141414141414",
        auditId: "15151515-1515-4151-8151-151515151515",
        formulaCode: "CLINIC-AUDIT",
      },
    });
    expect(auditFailed.statusCode).toBe(503);
    expect(auditFailed.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED",
    );
    expect(
      catalog.releases.some(
        (row) => row.datasetId === "clinic.formula.CLINIC-AUDIT",
      ),
    ).toBe(false);
  });

  it("lets the clinic-authored doctor review then publish as two actions", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(app);
    const created = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers,
      payload: formulaPayload,
    });
    expect(created.statusCode).toBe(200);

    const skipped = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${FORMULA_RELEASE_ID}/publish`,
      headers,
      payload: { auditId: "16161616-1616-4161-8161-161616161616" },
    });
    expect(skipped.statusCode).toBe(403);

    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${FORMULA_RELEASE_ID}/review`,
      headers,
      payload: {
        decision: "APPROVE",
        auditId: "17171717-1717-4171-8171-171717171717",
      },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().data.release.reviewStatus).toBe("APPROVED");
    expect(reviewed.json().data.release.status).toBe("STAGED");

    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${FORMULA_RELEASE_ID}/publish`,
      headers,
      payload: { auditId: "18181818-1818-4181-8181-181818181818" },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().data.release.status).toBe("ACTIVE");
  });
});
