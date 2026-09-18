import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "ten_a",
  "x-clinic-id": "cli_a",
  "x-correlation-id": "corr-instruction-test",
};
const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "bbbbbbbb-2222-4222-8222-222222222222";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  id = `${role.toLowerCase()}-1`,
  withPhysicianQualification = true,
): PrincipalResolver {
  const scope = { tenantId: "ten_a", clinicId: "cli_a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR" && withPhysicianQualification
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
      datasetId: "instruction-set-2026",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "示范西药说明书集",
      publisher: "NMPA规范",
      versionLabel: "2026-v1",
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
    audit: {
      id: "cccccccc-3333-4333-8333-333333333333",
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: RELEASE_ID,
      actorId: "importer@host",
      actorRole: "PLATFORM_ADMIN",
      correlationId: "corr-1",
      datasetId: "instruction-set-2026",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T00:00:00.000Z",
    },
  });
  return repository;
}

describe("knowledge drug instructions routes", () => {
  const validInstructionItem = {
    id: INSTRUCTION_ID,
    drugCode: "W001-AMOXICILLIN",
    genericName: "阿莫西林胶囊",
    approvalNumber: "国药准字H12345678",
    dosageForm: "胶囊剂",
    strength: "0.25g",
    indications: [
      { text: "溶血链球菌所致急性扁桃体炎", icd10Code: "J03" },
      { text: "急性支气管炎" },
    ],
    contraindications: [{ text: "青霉素过敏者禁用" }],
    adultDosage: {
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral",
      frequency: "tid",
      minDurationDays: 5,
      maxDurationDays: 7,
    },
    precautions: ["用药前必须皮试"],
    sourceName: "官方说明书范本",
    versionLabel: "2024V1",
  };

  it("imports structured drug instructions batch as DRAFT", async () => {
    const repository = await seededRepo();
    const app = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR"),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions`,
      headers,
      payload: {
        instructions: [validInstructionItem],
      },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.count).toBe(1);

    // Verify stored
    const list = await repository.listDrugInstructionsByRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: RELEASE_ID,
    });
    expect(list).toHaveLength(1);
    expect(list[0].reviewStatus).toBe("DRAFT");
    expect(list[0].indications).toHaveLength(2);
  });

  it("rejects non-doctor or non-physician review attempts with 403", async () => {
    const repository = await seededRepo();
    await repository.saveDrugInstructions({
      releaseId: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      instructions: [
        {
          ...validInstructionItem,
          releaseId: RELEASE_ID,
          tenantId: "ten_a",
          clinicId: "cli_a",
          adultDosage: {
            ...validInstructionItem.adultDosage,
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
          },
          reviewStatus: "DRAFT",
        },
      ],
    });

    // Nurse attempt
    const nurseApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("NURSE"),
    });
    apps.push(nurseApp);

    const nurseResp = await nurseApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
      },
    });
    expect(nurseResp.statusCode).toBe(403);

    // Doctor without physician qualification attempt
    const unqualifiedDoctorApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR", "unqualified-doc", false),
    });
    apps.push(unqualifiedDoctorApp);

    const unqResp = await unqualifiedDoctorApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
      },
    });
    expect(unqResp.statusCode).toBe(403);
  });

  it("allows licensed physician to review and approve instruction", async () => {
    const repository = await seededRepo();
    await repository.saveDrugInstructions({
      releaseId: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      instructions: [
        {
          ...validInstructionItem,
          releaseId: RELEASE_ID,
          tenantId: "ten_a",
          clinicId: "cli_a",
          adultDosage: {
            ...validInstructionItem.adultDosage,
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
          },
          reviewStatus: "DRAFT",
        },
      ],
    });

    const docApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR", "doctor-chief", true),
    });
    apps.push(docApp);

    const resp = await docApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
      },
    });

    expect(resp.statusCode).toBe(200);
    const body = resp.json();
    expect(body.ok).toBe(true);
    expect(body.data.instruction.reviewStatus).toBe("APPROVED");

    // Check audit created
    const audits = await repository.listAudits({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    const reviewAudit = audits.find(
      (a) => a.eventType === "KNOWLEDGE_RELEASE_APPROVED",
    );
    expect(reviewAudit).toBeDefined();
    expect(reviewAudit?.actorRole).toBe("DOCTOR");
  });

  it("returns 404 for draft or unactivated instructions when querying active instruction", async () => {
    const repository = await seededRepo();
    await repository.saveDrugInstructions({
      releaseId: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      instructions: [
        {
          ...validInstructionItem,
          releaseId: RELEASE_ID,
          tenantId: "ten_a",
          clinicId: "cli_a",
          adultDosage: {
            ...validInstructionItem.adultDosage,
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
          },
          reviewStatus: "DRAFT",
        },
      ],
    });

    const app = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR"),
    });
    apps.push(app);

    // 1. Initially draft -> 404
    const res1 = await app.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(res1.statusCode).toBe(404);

    // 2. Doctor approves instruction, but release still STAGED -> 404
    await repository.reviewDrugInstruction({
      instructionId: INSTRUCTION_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      reviewStatus: "APPROVED",
    });

    const res2 = await app.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(res2.statusCode).toBe(404);

    // 3. Release approved & activated -> 200
    const rel = (await repository.getRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: RELEASE_ID,
    }))!;
    await repository.saveReviewedRelease({
      release: {
        ...rel,
        reviewStatus: "APPROVED",
        reviewedBy: "doc-1",
        reviewedAt: "2026-09-18T00:00:00.000Z",
      },
      audit: {
        id: "aud-rev",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_APPROVED",
        releaseId: RELEASE_ID,
        actorId: "doc-1",
        actorRole: "DOCTOR",
        correlationId: "corr-rev",
        datasetId: rel.datasetId,
        contentSha256: rel.contentSha256,
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    await repository.savePublishedRelease({
      release: {
        ...rel,
        status: "ACTIVE",
        reviewStatus: "APPROVED",
      },
      audit: {
        id: "aud-pub",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
        releaseId: RELEASE_ID,
        actorId: "doc-1",
        actorRole: "DOCTOR",
        correlationId: "corr-pub",
        datasetId: rel.datasetId,
        contentSha256: rel.contentSha256,
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });

    const res3 = await app.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(res3.statusCode).toBe(200);
    const body3 = res3.json();
    expect(body3.data.instruction.drugCode).toBe("W001-AMOXICILLIN");
    expect(body3.data.instruction.adultDosage.doseAmount).toBe("500");
    expect(body3.data.instruction.indications).toEqual([
      { text: "溶血链球菌所致急性扁桃体炎", icd10Code: "J03" },
      { text: "急性支气管炎" },
    ]);
  });
});
