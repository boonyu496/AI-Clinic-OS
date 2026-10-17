import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Pool } from "pg";
import { buildApp } from "../app.js";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "../database/knowledge-reference-catalog-repository.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { importWesternLicensedKnowledge } from "../domain/knowledge-western-import-entry.js";
import {
  parseWesternLicensedAllowlist,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeLicensedGeneratedBy,
} from "../domain/knowledge-western-ingestion.js";
import { listPublishedKnowledgeIdentities } from "../domain/knowledge-retrieval-entry.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

const tenantId = "ten_aci0242";
const clinicId = "cli_aci0242";
const headers = {
  "x-tenant-id": tenantId,
  "x-clinic-id": clinicId,
  "x-correlation-id": "corr-aci-0242-licensed",
};
const RELEASE_ID = "02420000-0242-4242-8242-000000000021";
const IMPORT_AUDIT = "02420000-0242-4242-8242-0000000000c1";
const REVIEW_AUDIT = "02420000-0242-4242-8242-0000000000c2";
const PUBLISH_AUDIT = "02420000-0242-4242-8242-0000000000c3";
const REVOKE_AUDIT = "02420000-0242-4242-8242-0000000000c4";

const emptyOwnerAllowlist = parseWesternLicensedAllowlist({
  schemaVersion: "wp21-licensed-v1",
  allowedTenantIds: ["ten_a"],
  allowedClinicIds: ["cli_a", "cli_b"],
  allowedActorIds: ["importer@host"],
  allowedDatasetId: "clinic-licensed-western",
  licensePack: null,
  productLinks: [],
});
if (!emptyOwnerAllowlist.ok) {
  throw new Error(emptyOwnerAllowlist.message);
}

describeWithPostgres(
  "ACI-0242 isolated Postgres licensed-ingest rejection and synthetic withdraw",
  () => {
    const pool = new Pool({ connectionString: testDatabaseUrl });
    const database = new PostgresSqlDatabase(pool);
    const catalog = new PostgresKnowledgeReferenceCatalogRepository(database);
    const apps: ReturnType<typeof buildApp>[] = [];

    afterEach(async () => {
      await Promise.all(apps.splice(0).map(async (app) => app.close()));
    });

    afterAll(async () => {
      await resetScope();
      await pool.end();
    });

    beforeEach(async () => {
      await resetScope();
    });

    async function resetScope() {
      for (const scope of [
        { tenantId, clinicId },
        { tenantId: "ten_a", clinicId: "cli_a" },
      ]) {
        await database.query(
          `DELETE FROM knowledge_reference_drug WHERE tenant_id = $1 AND clinic_id = $2`,
          [scope.tenantId, scope.clinicId],
        );
        await database.query(
          `DELETE FROM knowledge_ingestion_audit WHERE tenant_id = $1 AND clinic_id = $2`,
          [scope.tenantId, scope.clinicId],
        );
        await database.query(
          `DELETE FROM knowledge_ingestion_release WHERE tenant_id = $1 AND clinic_id = $2`,
          [scope.tenantId, scope.clinicId],
        );
      }
    }

    function principalFor(
      role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
      id = `${role.toLowerCase()}-aci0242`,
    ): PrincipalResolver {
      const scope = { tenantId, clinicId };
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

    it("fails licensed ingest without an owner pack and withdraws a software probe batch", async () => {
      const ingest = await importWesternLicensedKnowledge({
        tenantId: "ten_a",
        clinicId: "cli_a",
        actorId: "importer@host",
        actorRole: westernKnowledgeFixtureImporterRole,
        correlationId: "corr-aci-0242-licensed",
        releaseId: RELEASE_ID,
        auditId: IMPORT_AUDIT,
        importedAt: "2026-09-19T06:20:00.000Z",
        payload: {
          datasetId: "clinic-licensed-western",
          sourceKind: "INTERNAL",
          licenseKind: "FIRST_PARTY_LICENSED",
          generatedBy: westernKnowledgeLicensedGeneratedBy,
          isPatientRecord: false,
          sourceUrl: "https://license.example/clinic-pack",
          versionLabel: "pack-v1",
          extractSha256: "b".repeat(64),
          allowedUse: "clinic-scoped-structured-fields",
          items: [
            {
              genericName: "许可路径软件探针",
              approvalNumber: "国药准字H02420001",
              drugType: "WESTERN",
              dataSource: "LICENSED_STRUCTURED_FIELDS",
            },
          ],
        },
        repository: catalog,
        licensedAllowlist: emptyOwnerAllowlist.allowlist,
      });
      expect(ingest).toMatchObject({
        ok: false,
        code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
      });
      const releasesAfterIngest = await catalog.listReleases({
        tenantId: "ten_a",
        clinicId: "cli_a",
      });
      expect(releasesAfterIngest).toEqual([]);

      const softwareProbe = {
        release: {
          id: RELEASE_ID,
          tenantId,
          clinicId,
          datasetId: "clinic-licensed-western",
          sourceKind: "INTERNAL",
          title: "许可路径软件探针",
          publisher: "clinic-licensed",
          versionLabel: "software-probe",
          licenseKind: "FIRST_PARTY_LICENSED",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "d".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "importer@host",
          importedAt: "2026-09-19T06:20:00.000Z",
          isPatientRecord: false,
        },
        drugs: [
          {
            id: "02420000-0242-4242-8242-000000000041",
            releaseId: RELEASE_ID,
            tenantId,
            clinicId,
            drugType: "WESTERN",
            genericName: "许可路径软件探针",
            pinyin: null,
            aliases: null,
            approvalNumber: "国药准字H02420001",
            atcCode: null,
            nedlCode: null,
            dosageForm: "片剂",
            strength: "0.25g",
            manufacturer: "LICENSED_PACK_TEST_ONLY",
            dataSource: "LICENSED_STRUCTURED_FIELDS",
            reviewStatus: "DRAFT",
            isPatientRecord: false,
          },
        ],
        audit: {
          id: randomUUID(),
          tenantId,
          clinicId,
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId: RELEASE_ID,
          actorId: "importer@host",
          actorRole: westernKnowledgeFixtureImporterRole,
          correlationId: "corr-aci-0242-licensed",
          datasetId: "clinic-licensed-western",
          contentSha256: "d".repeat(64),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-19T06:20:00.000Z",
        },
      } satisfies Parameters<typeof catalog.saveStagedRelease>[0];

      // Preserve the original malformed licensed claim as a negative case.
      const invalidReleaseId = "02420000-0242-4242-8242-000000000022";
      await catalog.saveStagedRelease({
        ...softwareProbe,
        release: {
          ...softwareProbe.release,
          id: invalidReleaseId,
          contentSha256: "e".repeat(64),
        },
        drugs: softwareProbe.drugs.map((drug) => ({
          ...drug,
          id: randomUUID(),
          releaseId: invalidReleaseId,
        })),
        audit: {
          ...softwareProbe.audit,
          id: randomUUID(),
          releaseId: invalidReleaseId,
          contentSha256: "e".repeat(64),
        },
      });
      // The withdraw positive case is explicitly synthetic, not licensed proof.
      await catalog.saveStagedRelease({
        ...softwareProbe,
        release: {
          ...softwareProbe.release,
          sourceKind: "SYNTHETIC_TEST_ONLY",
          licenseKind: "SYNTHETIC_TEST_ONLY",
        },
        drugs: softwareProbe.drugs.map((drug) => ({
          ...drug,
          dataSource: "NEDL_SYNTHETIC",
        })),
      });

      const app = buildApp({
        principalResolver: principalFor("DOCTOR"),
        knowledgeReferenceCatalogRepository: catalog,
      });
      apps.push(app);
      const invalidReview = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${invalidReleaseId}/review`,
        headers,
        payload: { decision: "APPROVE", auditId: randomUUID() },
      });
      expect(invalidReview.statusCode).toBe(409);
      expect(invalidReview.json().error.code).toBe(
        "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
      );
      expect(
        (
          await catalog.getRelease({
            tenantId,
            clinicId,
            releaseId: invalidReleaseId,
          })
        )?.reviewStatus,
      ).toBe("DRAFT");
      const reviewed = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
        headers,
        payload: { decision: "APPROVE", auditId: REVIEW_AUDIT },
      });
      expect(reviewed.statusCode).toBe(200);
      expect(reviewed.json().data.release.status).toBe("STAGED");

      const published = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
        headers,
        payload: { auditId: PUBLISH_AUDIT },
      });
      expect(published.statusCode).toBe(200);
      expect(published.json().data.release.status).toBe("ACTIVE");
      expect(published.json().data.release.sourceKind).toBe(
        "SYNTHETIC_TEST_ONLY",
      );
      expect(published.json().data.release.licenseKind).toBe(
        "SYNTHETIC_TEST_ONLY",
      );
      const publishedIdentities = await listPublishedKnowledgeIdentities(
        catalog,
        { tenantId, clinicId },
      );
      expect(
        publishedIdentities.map((row) => row.identity.displayName),
      ).toEqual(["许可路径软件探针"]);

      const conflict = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
        headers,
        payload: { auditId: PUBLISH_AUDIT },
      });
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json().error.code).toBe("KNOWLEDGE_ID_CONFLICT");
      const stillActive = await catalog.getRelease({
        tenantId,
        clinicId,
        releaseId: RELEASE_ID,
      });
      expect(stillActive?.status).toBe("ACTIVE");

      const revoked = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
        headers,
        payload: { auditId: REVOKE_AUDIT },
      });
      expect(revoked.statusCode).toBe(200);
      expect(revoked.json().data.release.status).toBe("REVOKED");
      const replay = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/revoke`,
        headers,
        payload: { auditId: REVOKE_AUDIT },
      });
      expect(replay.statusCode).toBe(200);
      expect(replay.json().data.release.status).toBe("REVOKED");
      const afterWithdraw = await listPublishedKnowledgeIdentities(catalog, {
        tenantId,
        clinicId,
      });
      expect(afterWithdraw).toEqual([]);
      const audits = await catalog.listAudits({ tenantId, clinicId });
      expect(
        audits.filter((row) => row.eventType === "KNOWLEDGE_RELEASE_REVOKED"),
      ).toHaveLength(1);
      expect(audits.filter((row) => row.id === REVOKE_AUDIT)).toHaveLength(1);
    });
  },
);
