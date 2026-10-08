import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  KnowledgeWriteOutcomeUnknownError,
  type KnowledgeIngestionAuditRecord,
} from "../domain/knowledge-western-ingestion.js";
import type { KnowledgeReleaseProvenance } from "../domain/knowledge-provenance.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const releaseId = "03270000-0000-4327-8327-000000000010";
const instructionId = "03270000-0000-4327-8327-000000000011";
const headers = { "x-tenant-id": "ten_a", "x-clinic-id": "cli_a" };
const product = {
  genericName: "TEST ONLY DRUG",
  approvalNumber: "TEST-APPROVAL",
  dosageForm: "TEST-FORM",
  strength: "TEST-STRENGTH",
  manufacturer: "TEST-MANUFACTURER",
};
const proof: KnowledgeReleaseProvenance = {
  purpose: "STRUCTURED_DRUG_INSTRUCTION",
  sourceFileSha256: "b".repeat(64),
  sourceUrl: "https://licensed.example/test-only",
  versionLabel: "test-v1",
  licenseReference: "TEST ONLY REGISTERED LICENSE",
  allowedUse: "clinic-scoped-structured-fields",
  productLinks: [product],
};
const instruction = {
  id: instructionId,
  drugCode: "TEST-CODE",
  ...product,
  sourceFileSha256: proof.sourceFileSha256,
  sourceUrl: proof.sourceUrl,
  versionLabel: proof.versionLabel,
  sourceName: "TEST ONLY",
  indications: [{ text: "TEST ONLY NOT MEDICAL CONTENT" }],
  contraindications: [],
  adultDosage: {
    doseAmount: "1",
    doseUnit: "mg",
    route: "oral",
    frequency: "once",
  },
};
function principal(actor = "doctor-a"): PrincipalResolver {
  return {
    async resolve() {
      return {
        id: actor,
        roleAssignments: [
          {
            role: "DOCTOR",
            tenantId: "ten_a",
            clinicId: "cli_a",
            active: true,
          },
        ],
        clinicMemberships: [
          { tenantId: "ten_a", clinicId: "cli_a", active: true },
        ],
        clinicalQualifications: [
          {
            type: "PHYSICIAN",
            tenantId: "ten_a",
            clinicId: "cli_a",
            active: true,
          },
        ],
      };
    },
  };
}
const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
async function setup() {
  const repo = new InMemoryKnowledgeReferenceCatalogRepository();
  // Server-controlled receipt fixture; no real license/content is created or implied.
  await repo.saveStagedRelease({
    release: {
      id: releaseId,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "clinic-licensed-western",
      sourceKind: "INTERNAL",
      licenseKind: "FIRST_PARTY_LICENSED",
      title: "TEST ONLY",
      publisher: "TEST ONLY",
      versionLabel: proof.versionLabel,
      sourceUrl: proof.sourceUrl,
      sourceRevision: `extract-sha256:${proof.sourceFileSha256}`,
      sourceProvenance: proof,
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "DRAFT",
      importedBy: "importer",
      importedAt: "2026-10-08T00:00:00Z",
      isPatientRecord: false,
    },
    drugs: [
      {
        id: "03270000-0000-4327-8327-000000000012",
        releaseId,
        tenantId: "ten_a",
        clinicId: "cli_a",
        drugType: "WESTERN",
        ...product,
        nedlCode: "TEST-CODE",
        pinyin: null,
        aliases: null,
        atcCode: null,
        dataSource: "LICENSED_STRUCTURED_FIELDS",
        reviewStatus: "DRAFT",
        isPatientRecord: false,
      },
    ],
    audit: audit("03270000-0000-4327-8327-000000000013"),
  });
  const app = buildApp({
    knowledgeReferenceCatalogRepository: repo,
    principalResolver: principal(),
  });
  apps.push(app);
  const reviewer = buildApp({
    knowledgeReferenceCatalogRepository: repo,
    principalResolver: principal("doctor-b"),
  });
  apps.push(reviewer);
  const request = (url: string, payload?: unknown) =>
    (url.endsWith("/drug-instructions/review") ? reviewer : app).inject({
      method: payload ? "POST" : "GET",
      url,
      headers,
      ...(payload ? { payload } : {}),
    });
  return { repo, app, request };
}
function audit(id: string): KnowledgeIngestionAuditRecord {
  return {
    id,
    tenantId: "ten_a",
    clinicId: "cli_a",
    eventType: "KNOWLEDGE_RELEASE_IMPORTED",
    releaseId,
    actorId: "importer",
    actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
    correlationId: "test-0327",
    datasetId: "clinic-licensed-western",
    contentSha256: "a".repeat(64),
    rowCount: 1,
    failureCode: null,
    recordedAt: "2026-10-08T00:00:00Z",
  };
}
const importId = "03270000-0000-4327-8327-000000000021";
const reviewId = "03270000-0000-4327-8327-000000000022";
const root = `/v1/knowledge/releases/${releaseId}`;

describe("ACI-0327 instruction provenance HTTP contract", () => {
  it("licensed original + exact product requires separate instruction/release review before active read", async () => {
    const { request, repo } = await setup();
    expect(
      (
        await request(`${root}/drug-instructions`, {
          instructions: [instruction],
          auditId: importId,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await request(`/v1/knowledge/drugs/TEST-CODE/instruction`)).statusCode,
    ).toBe(404);
    expect(
      (
        await request(`${root}/drug-instructions/review`, {
          instructionId,
          reviewStatus: "APPROVED",
          auditId: reviewId,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await request(`${root}/review`, {
          decision: "APPROVE",
          auditId: "03270000-0000-4327-8327-000000000023",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await request(`${root}/publish`, {
          auditId: "03270000-0000-4327-8327-000000000024",
        })
      ).statusCode,
    ).toBe(200);
    const active = await request(`/v1/knowledge/drugs/TEST-CODE/instruction`);
    expect(active.statusCode).toBe(200);
    expect(active.json().data.syntheticTestOnly).toBe(false);
    expect(active.json().data.instruction.manufacturer).toBe(
      product.manufacturer,
    );
    expect(repo.audits.find((row) => row.id === reviewId)?.resourceId).toBe(
      instructionId,
    );
    expect(
      (
        await request(`${root}/drug-instructions`, {
          instructions: [instruction],
          auditId: importId,
        })
      ).statusCode,
    ).toBe(201);
    expect(repo.audits.filter((row) => row.id === importId)).toHaveLength(1);
    expect(
      (
        await request(`${root}/drug-instructions`, {
          instructions: [instruction],
          auditId: "03270000-0000-4327-8327-000000000025",
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await request(`${root}/revoke`, {
          auditId: "03270000-0000-4327-8327-000000000026",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request(`/v1/knowledge/drugs/TEST-CODE/instruction`)).statusCode,
    ).toBe(404);
  });
  it.each([
    { approvalNumber: "OTHER-APPROVAL" },
    { strength: "OTHER-STRENGTH" },
    { dosageForm: "OTHER-FORM" },
    { manufacturer: "OTHER-FACTORY" },
    { sourceFileSha256: "c".repeat(64) },
    { sourceUrl: "https://other.example" },
    { versionLabel: "wrong-version" },
    { drugCode: "SAME-NAME-OTHER-PRODUCT" },
  ])("rejects same-name but different product/source %j", async (changes) => {
    const { request, repo } = await setup();
    const response = await request(`${root}/drug-instructions`, {
      instructions: [{ ...instruction, ...changes }],
      auditId: importId,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe(
      "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
    );
    expect(repo.drugInstructions).toHaveLength(0);
  });
  it("ordinary release review cannot approve an unreviewed instruction", async () => {
    const { request, repo } = await setup();
    expect(
      (
        await request(`${root}/drug-instructions`, {
          instructions: [instruction],
          auditId: importId,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await request(`${root}/review`, {
          decision: "APPROVE",
          auditId: reviewId,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await request(`${root}/publish`, {
          auditId: "03270000-0000-4327-8327-000000000024",
        })
      ).statusCode,
    ).toBe(200);
    expect(repo.drugInstructions[0]?.reviewStatus).toBe("DRAFT");
    expect(
      (await request(`/v1/knowledge/drugs/TEST-CODE/instruction`)).statusCode,
    ).toBe(404);
  });
  it("reconciles a lost review commit acknowledgement by the original auditId without another write", async () => {
    const { request, repo } = await setup();
    await request(`${root}/drug-instructions`, {
      instructions: [instruction],
      auditId: importId,
    });
    const original = repo.reviewDrugInstruction.bind(repo);
    let writes = 0;
    repo.reviewDrugInstruction = async (input) => {
      writes++;
      await original(input);
      throw new KnowledgeWriteOutcomeUnknownError();
    };
    const payload = {
      instructionId,
      reviewStatus: "APPROVED",
      auditId: reviewId,
    };
    expect(
      (await request(`${root}/drug-instructions/review`, payload)).statusCode,
    ).toBe(200);
    expect(
      (await request(`${root}/drug-instructions/review`, payload)).statusCode,
    ).toBe(200);
    expect(writes).toBe(1);
    expect(repo.audits.filter((row) => row.id === reviewId)).toHaveLength(1);
    expect(
      (
        await request(`${root}/drug-instructions/review`, {
          ...payload,
          reviewStatus: "REJECTED",
        })
      ).statusCode,
    ).toBe(409);
  });
  it("keeps an unconfirmed outcome unknown and never claims rollback", async () => {
    const { request, repo } = await setup();
    await request(`${root}/drug-instructions`, {
      instructions: [instruction],
      auditId: importId,
    });
    repo.reviewDrugInstruction = async () => {
      throw new KnowledgeWriteOutcomeUnknownError();
    };
    const response = await request(`${root}/drug-instructions/review`, {
      instructionId,
      reviewStatus: "APPROVED",
      auditId: reviewId,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "KNOWLEDGE_INSTRUCTION_OUTCOME_UNKNOWN",
    );
    expect(repo.audits.some((row) => row.id === reviewId)).toBe(false);
  });
});
