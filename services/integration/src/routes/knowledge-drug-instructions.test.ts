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
        auditId: "44444444-4444-4444-8444-444444444444",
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

  it("rejects import when auditId is missing with 400 (P2-6)", async () => {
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

    expect(response.statusCode).toBe(400);
  });

  it("rejects import into an already ACTIVE release with 409 (P1-4)", async () => {
    const repository = await seededRepo();
    const rel = (await repository.getRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: RELEASE_ID,
    }))!;
    await repository.savePublishedRelease({
      release: {
        ...rel,
        status: "ACTIVE",
        reviewStatus: "APPROVED",
      },
      audit: {
        id: "aud-pub-active",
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
        auditId: "44444444-4444-4444-8444-444444444444",
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("KNOWLEDGE_RELEASE_NOT_STAGED");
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
        auditId: "55555555-5555-4555-8555-555555555555",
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
        auditId: "66666666-6666-4666-8666-666666666666",
      },
    });
    expect(unqResp.statusCode).toBe(403);
  });

  it("rejects self-review when reviewing doctor is the importer with 403 (P2-6)", async () => {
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

    // In seededRepo, importedBy is "importer@host"
    const importerDocApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR", "importer@host", true),
    });
    apps.push(importerDocApp);

    const resp = await importerDocApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
        auditId: "77777777-7777-4777-8777-777777777777",
      },
    });
    expect(resp.statusCode).toBe(403);
    expect(resp.json().error.code).toBe("KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN");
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
        auditId: "77777777-7777-4777-8777-777777777777",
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

  it("fails closed with 503 and rolls back instruction to DRAFT when audit persistence fails (P1-2)", async () => {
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

    // Inject simulated audit failure
    repository.failNextPersistAudit = true;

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
        auditId: "77777777-7777-4777-8777-888888888888",
      },
    });

    expect(resp.statusCode).toBe(503);
    expect(resp.json().error.code).toBe("KNOWLEDGE_REVIEW_AUDIT_FAILED");

    // CRITICAL: Instruction in repository MUST remain DRAFT, NOT APPROVED!
    const list = await repository.listDrugInstructionsByRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: RELEASE_ID,
    });
    expect(list[0].reviewStatus).toBe("DRAFT");
  });

  it("rejects reviewing instruction belonging to different release with 404 (P1-3)", async () => {
    const repository = await seededRepo();
    const otherReleaseId = "ffffffff-9999-4999-8999-999999999999";
    await repository.saveStagedRelease({
      release: {
        id: otherReleaseId,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "instruction-set-other",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "另一个批次",
        publisher: "NMPA规范",
        versionLabel: "2026-v2",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "b".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      },
      audit: {
        id: "cccccccc-3333-4333-8333-444444444444",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: otherReleaseId,
        actorId: "importer@host",
        actorRole: "PLATFORM_ADMIN",
        correlationId: "corr-other",
        datasetId: "instruction-set-other",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });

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
          reviewStatus: "DRAFT",
        },
      ],
    });

    const docApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR", "doctor-chief", true),
    });
    apps.push(docApp);

    // Call review on URL for otherReleaseId, but passing instructionId from RELEASE_ID
    const resp = await docApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${otherReleaseId}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
        auditId: "77777777-7777-4777-8777-999999999999",
      },
    });

    expect(resp.statusCode).toBe(404);
  });

  it("rejects re-reviewing non-DRAFT instructions with 409 (P1-3)", async () => {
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
          reviewStatus: "REJECTED",
        },
      ],
    });

    const docApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("DOCTOR", "doctor-chief", true),
    });
    apps.push(docApp);

    // Attempt to approve a REJECTED instruction
    const resp = await docApp.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
        auditId: "77777777-7777-4777-8777-aaaaaaaaaaaa",
      },
    });

    expect(resp.statusCode).toBe(409);
    expect(resp.json().error.code).toBe("KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT");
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
      releaseId: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      reviewStatus: "APPROVED",
      audit: {
        id: "aud-rev-inst-1",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_APPROVED",
        releaseId: RELEASE_ID,
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-rev",
        datasetId: "instruction-set-2026",
        contentSha256: "a".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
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

  it("enforces authentication and physician authorization on GET instruction (P1-1)", async () => {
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
          reviewStatus: "APPROVED",
        },
      ],
    });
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
        id: "aud-rev-auth",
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
        id: "aud-pub-auth",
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

    // 1. Without principalResolver configured -> 503 (MUST NOT be 200)
    const unauthApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      // no principalResolver
    });
    apps.push(unauthApp);

    const resUnauth = await unauthApp.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(resUnauth.statusCode).not.toBe(200);

    // 2. Nurse caller -> 403
    const nurseApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("NURSE"),
    });
    apps.push(nurseApp);

    const resNurse = await nurseApp.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(resNurse.statusCode).toBe(403);

    // 3. Platform admin -> 403
    const adminApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: principal("PLATFORM_ADMIN"),
    });
    apps.push(adminApp);

    const resAdmin = await adminApp.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers,
    });
    expect(resAdmin.statusCode).toBe(403);

    // 4. Cross-clinic doctor -> 403
    const crossClinicResolver: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue({
        id: "doc-other-clinic",
        roleAssignments: [
          {
            role: "DOCTOR",
            tenantId: "ten_b",
            clinicId: "cli_b",
            active: true,
          },
        ],
        clinicMemberships: [
          { tenantId: "ten_b", clinicId: "cli_b", active: true },
        ],
        clinicalQualifications: [
          {
            type: "PHYSICIAN",
            tenantId: "ten_b",
            clinicId: "cli_b",
            active: true,
          },
        ],
      }),
    };
    const crossApp = buildApp({
      knowledgeReferenceCatalogRepository: repository,
      principalResolver: crossClinicResolver,
    });
    apps.push(crossApp);

    const resCross = await crossApp.inject({
      method: "GET",
      url: `/v1/knowledge/drugs/W001-AMOXICILLIN/instruction`,
      headers, // requesting ten_a/cli_a
    });
    expect(resCross.statusCode).toBe(403);
  });
});
