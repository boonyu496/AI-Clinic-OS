import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "ten_a",
  "x-clinic-id": "cli_a",
  "x-correlation-id": "knowledge-review-1",
};
const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const IMPORT_AUDIT = "cccccccc-3333-4333-8333-333333333333";
const REVIEW_AUDIT = "bbbbbbbb-2222-4222-8222-222222222222";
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

async function seededRepo() {
  const repository = new InMemoryKnowledgeReferenceCatalogRepository();
  await repository.saveStagedRelease({
    release: {
      id: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成西药夹具",
      publisher: "synthetic",
      versionLabel: "wp21-v1",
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
    drugs: [
      {
        id: "eeeeeeee-5555-4555-8555-555555555555",
        releaseId: RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        drugType: "WESTERN",
        genericName: "合成示范西药",
        pinyin: null,
        aliases: null,
        approvalNumber: null,
        atcCode: null,
        nedlCode: "SYN-001",
        dosageForm: "片剂",
        strength: "0.25g",
        manufacturer: null,
        dataSource: "NEDL_SYNTHETIC",
        reviewStatus: "DRAFT",
        isPatientRecord: false,
      },
    ],
    audit: {
      id: IMPORT_AUDIT,
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: RELEASE_ID,
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-import",
      datasetId: "nedl-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T00:00:00.000Z",
    },
  });
  return repository;
}

describe("knowledge release review API", () => {
  it("lets a doctor approve then publish as two actions", async () => {
    const repository = await seededRepo();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const listed = await app.inject({
      method: "GET",
      url: "/v1/knowledge/releases",
      headers,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().data.releases[0]).toMatchObject({
      reviewStatus: "DRAFT",
      status: "STAGED",
      isL4: false,
    });

    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().data.release).toMatchObject({
      reviewStatus: "APPROVED",
      status: "STAGED",
    });

    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().data.release).toMatchObject({
      reviewStatus: "APPROVED",
      status: "ACTIVE",
      publishedClinicScoped: true,
      isL4: false,
    });
    expect(
      repository.audits.some(
        (row) => row.eventType === "KNOWLEDGE_RELEASE_APPROVED",
      ),
    ).toBe(true);
    expect(
      repository.audits.some(
        (row) => row.eventType === "KNOWLEDGE_RELEASE_ACTIVATED",
      ),
    ).toBe(true);
  });

  it("persists opposite review decisions as reconstructable audit events", async () => {
    const repository = await seededRepo();
    const rejectReleaseId = "aaaaaaaa-1111-4111-8111-111111111112";
    const rejectAuditId = "bbbbbbbb-2222-4222-8222-222222222223";
    await repository.saveStagedRelease({
      release: {
        id: rejectReleaseId,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "nedl-2026-synthetic-reject",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "合成拒绝夹具",
        publisher: "synthetic",
        versionLabel: "wp23-reject",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      },
      drugs: [
        {
          id: "eeeeeeee-5555-4555-8555-555555555556",
          releaseId: rejectReleaseId,
          tenantId: "ten_a",
          clinicId: "cli_a",
          drugType: "WESTERN",
          genericName: "合成拒绝西药",
          pinyin: null,
          aliases: null,
          approvalNumber: null,
          atcCode: null,
          nedlCode: "SYN-REJECT",
          dosageForm: "片剂",
          strength: "0.25g",
          manufacturer: null,
          dataSource: "NEDL_SYNTHETIC",
          reviewStatus: "DRAFT",
          isPatientRecord: false,
        },
      ],
      audit: {
        id: "cccccccc-3333-4333-8333-333333333334",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: rejectReleaseId,
        actorId: "importer@host",
        actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
        correlationId: "corr-import-reject",
        datasetId: "nedl-2026-synthetic-reject",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);

    const approved = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    const rejected = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${rejectReleaseId}/review`,
      headers,
      payload: { decision: "REJECT", auditId: rejectAuditId },
    });
    expect(approved.statusCode).toBe(200);
    expect(rejected.statusCode).toBe(200);

    const approveAudit = repository.audits.find(
      (row) => row.id === REVIEW_AUDIT,
    );
    const rejectAudit = repository.audits.find(
      (row) => row.id === rejectAuditId,
    );
    expect(approveAudit).toMatchObject({
      eventType: "KNOWLEDGE_RELEASE_APPROVED",
      actorId: "doctor-1",
      clinicId: "cli_a",
      tenantId: "ten_a",
      releaseId: RELEASE_ID,
      failureCode: null,
    });
    expect(rejectAudit).toMatchObject({
      eventType: "KNOWLEDGE_RELEASE_REJECTED",
      actorId: "doctor-1",
      clinicId: "cli_a",
      tenantId: "ten_a",
      releaseId: rejectReleaseId,
      failureCode: null,
    });
    expect(approveAudit?.correlationId.length).toBeGreaterThan(0);
    expect(rejectAudit?.correlationId.length).toBeGreaterThan(0);
    expect(approveAudit?.eventType).not.toBe(rejectAudit?.eventType);
    expect(
      repository.releases.find((row) => row.id === RELEASE_ID)?.reviewStatus,
    ).toBe("APPROVED");
    expect(
      repository.releases.find((row) => row.id === rejectReleaseId)
        ?.reviewStatus,
    ).toBe("REJECTED");
  });

  it("refuses nurse review and draft publish", async () => {
    const repository = await seededRepo();
    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(nurseApp);
    const nurse = await nurseApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(nurse.statusCode).toBe(403);

    const doctorApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(doctorApp);
    const skipped = await doctorApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(skipped.statusCode).toBe(403);
    expect(skipped.json().error.code).toBe(
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
    );
  });

  it("refuses the importer as reviewer and returns identity rows only", async () => {
    const repository = await seededRepo();
    const app = buildApp({
      principalResolver: principal("DOCTOR", "importer@host"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const detail = await app.inject({
      method: "GET",
      url: `/v1/knowledge/releases/${RELEASE_ID}`,
      headers,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.identityRows).toEqual([
      {
        kind: "drug",
        code: "SYN-001",
        displayName: "合成示范西药",
        reviewStatus: "DRAFT",
      },
    ]);
    expect(
      (detail.json().data.identityRows[0] as { originalText?: string })
        .originalText,
    ).toBeUndefined();

    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(403);
    expect(reviewed.json().error.code).toBe("KNOWLEDGE_REVIEW_NOT_AUTHORIZED");
  });

  it("refuses missing and empty releases and fails closed when audit persist throws", async () => {
    const repository = await seededRepo();
    const missingApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(missingApp);
    const missing = await missingApp.inject({
      method: "POST",
      url: "/v1/knowledge/releases/ffffffff-6666-4666-8666-666666666666/review",
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().error.code).toBe("KNOWLEDGE_ROW_INVALID");

    const emptyRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    await emptyRepo.saveStagedRelease({
      release: {
        id: "ffffffff-7777-4777-8777-777777777777",
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "empty-dataset",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "空批次",
        publisher: "synthetic",
        versionLabel: "empty",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "b".repeat(64),
        rowCount: 0,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      },
      drugs: [],
      audit: {
        id: IMPORT_AUDIT,
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: "ffffffff-7777-4777-8777-777777777777",
        actorId: "importer@host",
        actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
        correlationId: "corr-empty",
        datasetId: "empty-dataset",
        contentSha256: "b".repeat(64),
        rowCount: 0,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });
    const emptyApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: emptyRepo,
    });
    apps.push(emptyApp);
    const empty = await emptyApp.inject({
      method: "POST",
      url: "/v1/knowledge/releases/ffffffff-7777-4777-8777-777777777777/review",
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(empty.statusCode).toBe(409);
    expect(empty.json().error.code).toBe("KNOWLEDGE_EMPTY_RELEASE");

    const persistRepo = await seededRepo();
    persistRepo.failNextSuccessAudit = true;
    const persistApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: persistRepo,
    });
    apps.push(persistApp);
    const failed = await persistApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error.code).toBe("KNOWLEDGE_REVIEW_AUDIT_FAILED");
    expect(failed.json().error.message).toContain("未改变批次状态");
    expect(persistRepo.releases[0]?.reviewStatus).toBe("DRAFT");
    expect(
      persistRepo.audits.some(
        (row) =>
          row.id === REVIEW_AUDIT &&
          row.eventType === "KNOWLEDGE_RELEASE_APPROVED",
      ),
    ).toBe(false);
    expect(
      persistRepo.audits.some(
        (row) =>
          row.id === REVIEW_AUDIT &&
          row.eventType === "KNOWLEDGE_RELEASE_REVIEW_FAILED",
      ),
    ).toBe(true);
  });

  it("reconciles review COMMIT-ack loss without claiming unchanged or appending failure", async () => {
    const repository = await seededRepo();
    repository.failNextCommitAck = true;
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().data.release.reviewStatus).toBe("APPROVED");
    expect(repository.releases[0]?.reviewStatus).toBe("APPROVED");
    expect(
      repository.audits
        .filter((row) => row.id === REVIEW_AUDIT)
        .map((row) => row.eventType),
    ).toEqual(["KNOWLEDGE_RELEASE_APPROVED"]);
  });

  it("reconciles publish COMMIT-ack loss without claiming unchanged or appending failure", async () => {
    const repository = await seededRepo();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    repository.failNextCommitAck = true;
    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().data.release.status).toBe("ACTIVE");
    expect(repository.releases[0]?.status).toBe("ACTIVE");
    expect(
      repository.audits
        .filter((row) => row.id === PUBLISH_AUDIT)
        .map((row) => row.eventType),
    ).toEqual(["KNOWLEDGE_RELEASE_ACTIVATED"]);
  });

  it("fails closed on publish audit insert without activating the release", async () => {
    const repository = await seededRepo();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    repository.failNextSuccessAudit = true;
    const failed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error.code).toBe("KNOWLEDGE_PUBLISH_AUDIT_FAILED");
    expect(failed.json().error.message).toContain("未改变批次状态");
    expect(repository.releases[0]?.status).toBe("STAGED");
    expect(
      repository.audits.some(
        (row) =>
          row.id === PUBLISH_AUDIT &&
          row.eventType === "KNOWLEDGE_RELEASE_ACTIVATED",
      ),
    ).toBe(false);
  });

  it("lets a physician revoke ACTIVE knowledge and excludes it from later reads", async () => {
    const repository = await seededRepo();
    const revokeAudit = "eeeeeeee-5555-4555-8555-555555555501";
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(published.statusCode).toBe(200);
    const importerApp = buildApp({
      principalResolver: principal("DOCTOR", "importer@host"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(importerApp);
    const importerRevoke = await importerApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: "ffffffff-6666-4666-8666-666666666602" },
    });
    expect(importerRevoke.statusCode).toBe(403);
    const revoked = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: revokeAudit },
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().data.release).toMatchObject({
      status: "REVOKED",
      reviewStatus: "APPROVED",
      publishedClinicScoped: false,
      isL4: false,
    });
    expect(repository.releases[0]?.status).toBe("REVOKED");
    expect(
      repository.audits.some(
        (row) =>
          row.id === revokeAudit &&
          row.eventType === "KNOWLEDGE_RELEASE_REVOKED",
      ),
    ).toBe(true);

    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(nurseApp);
    const nurse = await nurseApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: "ffffffff-6666-4666-8666-666666666601" },
    });
    expect(nurse.statusCode).toBe(403);
  });

  it("replays the original revoke auditId as 200 and conflicts on a reused key", async () => {
    const repository = await seededRepo();
    const revokeAudit = "eeeeeeee-5555-4555-8555-555555555501";
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
    });
    apps.push(app);
    const reviewed = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
    });
    expect(reviewed.statusCode).toBe(200);
    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(published.statusCode).toBe(200);
    const conflict = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: PUBLISH_AUDIT },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe("KNOWLEDGE_ID_CONFLICT");
    expect(repository.releases[0]?.status).toBe("ACTIVE");
    const revoked = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: revokeAudit },
    });
    expect(revoked.statusCode).toBe(200);
    const replay = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
      headers,
      payload: { auditId: revokeAudit },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.release.status).toBe("REVOKED");
    expect(
      repository.audits.filter(
        (row) =>
          row.id === revokeAudit &&
          row.eventType === "KNOWLEDGE_RELEASE_REVOKED",
      ),
    ).toHaveLength(1);
  });
});
