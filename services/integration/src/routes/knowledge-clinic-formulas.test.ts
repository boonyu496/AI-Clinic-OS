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
  expectedVersion = 0,
) {
  await repository.saveWithAudit({
    clinicExists: true,
    expectedVersion,
    payloadHash: "b".repeat(64),
    record: {
      tenantId: "ten_a",
      clinicId: "cli_a",
      medicineType,
      version: expectedVersion + 1,
      lastIdempotencyKey: `seed-medicine-type-${medicineType}-${expectedVersion}`,
      lastCorrelationId: `seed-medicine-type-${medicineType}-${expectedVersion}`,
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
  composition: [
    {
      herbCode: "HERB-001",
      role: "JUN",
      sourceReleaseId: HERB_RELEASE_ID,
      sourceRowId: HERB_ID,
      sourceVersionLabel: "wp22-v1",
    },
  ],
};

const formulaHeaders = {
  ...headers,
  "idempotency-key": FORMULA_AUDIT,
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
      headers: formulaHeaders,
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
      headers: {
        ...headers,
        "idempotency-key": "88888888-8888-4888-8888-888888888888",
      },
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

  it("rejects non-decimal amountG at the author API without inventing 9g", async () => {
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
      headers: formulaHeaders,
      payload: {
        ...formulaPayload,
        composition: [
          {
            ...formulaPayload.composition[0],
            amountG: "abc",
            processing: "RAW",
          },
        ],
      },
    });
    expect(created.statusCode).toBe(400);
    expect(created.json().error.code).not.toBe("KNOWLEDGE_UNAVAILABLE");
    expect(JSON.stringify(created.json())).not.toContain('"9"');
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
      headers: formulaHeaders,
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
      headers: {
        ...headers,
        "idempotency-key": "13131313-1313-4131-8131-131313131313",
      },
      payload: {
        ...formulaPayload,
        releaseId: "12121212-1212-4121-8121-121212121212",
        auditId: "13131313-1313-4131-8131-131313131313",
        formulaCode: "CLINIC-MISS",
        composition: [
          {
            herbCode: "HERB-MISSING",
            role: "JUN",
            sourceReleaseId: HERB_RELEASE_ID,
            sourceRowId: "14141414-1414-4141-8141-141414141414",
            sourceVersionLabel: "wp22-v1",
          },
        ],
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
      headers: {
        ...headers,
        "idempotency-key": "15151515-1515-4151-8151-151515151515",
      },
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
      headers: formulaHeaders,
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

  it("replays the original receipt for the same key and payload", async () => {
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
    const first = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(first.statusCode).toBe(200);
    const auditsAfterFirst = catalog.audits.filter(
      (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
    ).length;
    const replayed = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(replayed.statusCode).toBe(200);
    expect(replayed.json().data.replayed).toBe(true);
    expect(
      catalog.audits.filter(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
      ).length,
    ).toBe(auditsAfterFirst);
    expect(
      catalog.audits.some(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
      ),
    ).toBe(false);

    const conflict = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: { ...formulaPayload, formulaName: "另一名称" },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT",
    );
  });

  it("rejects ambiguous herb codes and empty official codes", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    const otherRelease = "99999999-aaaa-4aaa-8aaa-999999999999";
    const otherHerb = "88888888-aaaa-4aaa-8aaa-888888888888";
    await catalog.saveStagedRelease({
      release: {
        id: otherRelease,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "tcm-other",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "另一合成饮片",
        publisher: "synthetic",
        versionLabel: "other-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "d".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      },
      herbs: [
        {
          id: otherHerb,
          releaseId: otherRelease,
          tenantId: "ten_a",
          clinicId: "cli_a",
          drugType: "TCM_HERB",
          genericName: "另一味合成饮片",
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
        id: "21212121-2121-4121-8121-212121212121",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: otherRelease,
        actorId: "importer@host",
        actorRole: "DOCTOR",
        correlationId: "herb-other",
        datasetId: "tcm-other",
        contentSha256: "d".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });
    await catalog.saveReviewedRelease({
      release: {
        id: otherRelease,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "tcm-other",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "另一合成饮片",
        publisher: "synthetic",
        versionLabel: "other-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        contentSha256: "d".repeat(64),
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
        id: "22222222-2222-4222-8222-222222222222",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_APPROVED",
        releaseId: otherRelease,
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "herb-other-review",
        datasetId: "tcm-other",
        contentSha256: "d".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T12:00:00.000Z",
      },
    });
    await catalog.savePublishedRelease({
      release: {
        id: otherRelease,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "tcm-other",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "另一合成饮片",
        publisher: "synthetic",
        versionLabel: "other-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        contentSha256: "d".repeat(64),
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
        id: "23232323-2323-4232-8232-232323232323",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
        releaseId: otherRelease,
        actorId: "doctor-2",
        actorRole: "DOCTOR",
        correlationId: "herb-other-publish",
        datasetId: "tcm-other",
        contentSha256: "d".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T12:05:00.000Z",
      },
    });
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(app);
    const ambiguous = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: {
        ...headers,
        "idempotency-key": "24242424-2424-4242-8242-242424242424",
      },
      payload: {
        ...formulaPayload,
        releaseId: "25252525-2525-4252-8252-252525252525",
        auditId: "24242424-2424-4242-8242-242424242424",
        formulaCode: "CLINIC-AMB",
        composition: [
          {
            herbCode: "HERB-001",
            role: "JUN",
            sourceReleaseId: HERB_RELEASE_ID,
            sourceRowId: HERB_ID,
            sourceVersionLabel: "wp22-v1",
          },
        ],
      },
    });
    expect(ambiguous.statusCode).toBe(409);
    expect(ambiguous.json().error.code).toBe("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    expect(
      catalog.releases.some(
        (row) => row.datasetId === "clinic.formula.CLINIC-AMB",
      ),
    ).toBe(false);

    catalog.herbs[0]!.nedlCode = "";
    const emptyCode = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: {
        ...headers,
        "idempotency-key": "28282828-2828-4282-8282-282828282828",
      },
      payload: {
        ...formulaPayload,
        releaseId: "29292929-2929-4292-8292-292929292929",
        auditId: "28282828-2828-4282-8282-282828282828",
        formulaCode: "CLINIC-EMPTY",
      },
    });
    expect(emptyCode.statusCode).toBe(409);
    expect(emptyCode.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
    );
  });

  it("rechecks medicine type and herb status at commit time", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    catalog.beforeClinicFormulaCommit = async () => {
      await seedMedicineType(profiles, "WESTERN", 1);
    };
    const typeApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(typeApp);
    const switched = await typeApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: {
        ...headers,
        "idempotency-key": "30303030-3030-4303-8303-303030303030",
      },
      payload: {
        ...formulaPayload,
        releaseId: "31313131-3131-4131-8131-313131313131",
        auditId: "30303030-3030-4303-8303-303030303030",
        formulaCode: "CLINIC-SWITCH",
      },
    });
    expect(switched.statusCode).toBe(409);
    expect(switched.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED",
    );
    expect(
      catalog.releases.some(
        (row) => row.datasetId === "clinic.formula.CLINIC-SWITCH",
      ),
    ).toBe(false);

    const revokedCatalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const revokedProfiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(revokedCatalog);
    await seedMedicineType(revokedProfiles, "TCM");
    revokedCatalog.beforeClinicFormulaCommit = async () => {
      const release = revokedCatalog.releases.find(
        (row) => row.id === HERB_RELEASE_ID,
      );
      if (release) release.status = "REVOKED";
    };
    const revokeApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: revokedCatalog,
      clinicMedicalProfileRepository: revokedProfiles,
    });
    apps.push(revokeApp);
    const revoked = await revokeApp.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(revoked.statusCode).toBe(409);
    expect(revoked.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
    );
    expect(
      revokedCatalog.releases.some(
        (row) => row.datasetId === "clinic.formula.CLINIC-COLD",
      ),
    ).toBe(false);
  });

  it("keeps unknown writes locked until the original receipt is verified", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    catalog.failNextCommitAck = true;
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(app);
    const unknown = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(unknown.statusCode).toBe(200);
    const receipt = catalog.clinicFormulaReceipts[0];
    expect(receipt?.status).toBe("SUCCEEDED");
    const verified = await app.inject({
      method: "GET",
      url: `/v1/knowledge/clinic-formulas/operations/${FORMULA_AUDIT}?releaseId=${FORMULA_RELEASE_ID}&payloadHash=${receipt?.payloadHash}`,
      headers,
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data.receipt.status).toBe("SUCCEEDED");

    const missing = await app.inject({
      method: "GET",
      url: `/v1/knowledge/clinic-formulas/operations/${FORMULA_AUDIT}?releaseId=${FORMULA_RELEASE_ID}&payloadHash=${"e".repeat(64)}`,
      headers,
    });
    expect(missing.statusCode).toBe(200);
    expect(missing.json().data.receipt.status).toBe("OUTCOME_UNKNOWN");
  });

  it("rejects rebinding the same auditId and payload to a different releaseId", async () => {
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
    const first = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(first.statusCode).toBe(200);
    const authored = catalog.audits.filter(
      (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
    ).length;
    const otherRelease = "aeaeaeae-6666-4666-8666-666666666666";
    const rebound = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: { ...formulaPayload, releaseId: otherRelease },
    });
    expect(rebound.statusCode).toBe(409);
    expect(rebound.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT",
    );
    expect(
      catalog.audits.filter(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
      ).length,
    ).toBe(authored);
    expect(
      catalog.audits.some(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
      ),
    ).toBe(false);
    expect(catalog.releases.some((row) => row.id === otherRelease)).toBe(false);
  });

  it("rejects a same-code herb published after pre-read and before save", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    const otherRelease = "99999999-aaaa-4aaa-8aaa-999999999999";
    const otherHerb = "88888888-aaaa-4aaa-8aaa-888888888888";
    catalog.beforeClinicFormulaCommit = () => {
      catalog.beforeClinicFormulaCommit = undefined;
      catalog.releases.push({
        id: otherRelease,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "tcm-other",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "另一合成饮片",
        publisher: "synthetic",
        versionLabel: "other-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "d".repeat(64),
        rowCount: 1,
        status: "ACTIVE",
        reviewStatus: "APPROVED",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      });
      catalog.herbs.push({
        id: otherHerb,
        releaseId: otherRelease,
        tenantId: "ten_a",
        clinicId: "cli_a",
        drugType: "TCM_HERB",
        genericName: "另一味合成饮片",
        pinyin: null,
        aliases: null,
        nedlCode: "HERB-001",
        tcmCategory: null,
        tcmNature: null,
        tcmFlavor: null,
        tcmMeridians: null,
        tcmToxicity: null,
        dataSource: "TCM_DB_SYNTHETIC",
        reviewStatus: "APPROVED",
        isPatientRecord: false,
      });
    };
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(app);
    const created = await app.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(created.statusCode).toBe(409);
    expect(created.json().error.code).toBe("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    expect(
      catalog.releases.some(
        (row) => row.datasetId === "clinic.formula.CLINIC-COLD",
      ),
    ).toBe(false);
    expect(
      catalog.audits.some(
        (row) =>
          row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED" &&
          row.failureCode === null,
      ),
    ).toBe(false);
  });

  it("does not treat another doctor's succeeded receipt as clinic pending write", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    const appA = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    const appB = buildApp({
      principalResolver: principal("DOCTOR", "doctor-2"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(appA, appB);
    const first = await appA.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: formulaHeaders,
      payload: formulaPayload,
    });
    expect(first.statusCode).toBe(200);
    const pendingB = await appB.inject({
      method: "GET",
      url: "/v1/knowledge/clinic-formulas/pending-write",
      headers,
    });
    expect(pendingB.statusCode).toBe(200);
    expect(pendingB.json().data.pendingWrite).toBeNull();
    expect(pendingB.json().data.isOwn).toBe(false);
    expect(pendingB.json().data.ownLatestReceipt).toBeNull();
    const second = await appB.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: {
        ...headers,
        "idempotency-key": "abababab-2222-4222-8222-222222222222",
      },
      payload: {
        ...formulaPayload,
        releaseId: "acacacac-6666-4666-8666-666666666666",
        auditId: "abababab-2222-4222-8222-222222222222",
        formulaCode: "CLINIC-B",
        formulaName: "医师乙方",
      },
    });
    expect(second.statusCode).toBe(200);
  });

  it("keeps a foreign unknown write gated and allows audited confirmed-absent reconcile", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    const profiles = new InMemoryClinicMedicalProfileRepository();
    await seedApprovedHerb(catalog);
    await seedMedicineType(profiles, "TCM");
    catalog.clinicFormulaReceipts.push({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      auditId: FORMULA_AUDIT,
      releaseId: FORMULA_RELEASE_ID,
      payloadHash: "a".repeat(64),
      status: "OUTCOME_UNKNOWN",
      formulaCode: "CLINIC-COLD",
      formulaName: "本诊所感冒方",
      correlationId: "clinic-formula-1",
      createdAt: "2026-09-18T00:00:00.000Z",
    });
    const appA = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    const appB = buildApp({
      principalResolver: principal("DOCTOR", "doctor-2"),
      knowledgeReferenceCatalogRepository: catalog,
      clinicMedicalProfileRepository: profiles,
    });
    apps.push(appA, appB);
    const pendingB = await appB.inject({
      method: "GET",
      url: "/v1/knowledge/clinic-formulas/pending-write",
      headers,
    });
    expect(pendingB.json().data.pendingWrite?.actorId).toBe("doctor-1");
    expect(pendingB.json().data.isOwn).toBe(false);
    const blocked = await appB.inject({
      method: "POST",
      url: "/v1/knowledge/clinic-formulas",
      headers: {
        ...headers,
        "idempotency-key": "abababab-2222-4222-8222-222222222222",
      },
      payload: {
        ...formulaPayload,
        releaseId: "acacacac-6666-4666-8666-666666666666",
        auditId: "abababab-2222-4222-8222-222222222222",
        formulaCode: "CLINIC-B",
      },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe(
      "KNOWLEDGE_CLINIC_FORMULA_WRITE_PENDING",
    );
    const foreignReconcile = await appB.inject({
      method: "POST",
      url: `/v1/knowledge/clinic-formulas/operations/${FORMULA_AUDIT}/reconcile`,
      headers,
      payload: {
        releaseId: FORMULA_RELEASE_ID,
        payloadHash: "a".repeat(64),
      },
    });
    expect(foreignReconcile.statusCode).toBe(409);
    const reconciled = await appA.inject({
      method: "POST",
      url: `/v1/knowledge/clinic-formulas/operations/${FORMULA_AUDIT}/reconcile`,
      headers,
      payload: {
        releaseId: FORMULA_RELEASE_ID,
        payloadHash: "a".repeat(64),
      },
    });
    expect(reconciled.statusCode).toBe(200);
    expect(reconciled.json().data.receipt.status).toBe("CONFIRMED_ABSENT");
    expect(
      catalog.audits.some(
        (row) => row.eventType === "KNOWLEDGE_CLINIC_FORMULA_RECONCILED",
      ),
    ).toBe(true);
    const pendingAfter = await appB.inject({
      method: "GET",
      url: "/v1/knowledge/clinic-formulas/pending-write",
      headers,
    });
    expect(pendingAfter.json().data.pendingWrite).toBeNull();
  });
});
