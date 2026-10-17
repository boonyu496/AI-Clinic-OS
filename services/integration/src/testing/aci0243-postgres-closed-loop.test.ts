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
import { InMemoryMedicationCandidateAuditRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-audit-repository.js";
import {
  InMemoryMedicationCandidateApplyReceiptRepository,
  InMemoryMedicationCandidateApplyWriter,
} from "../adapters/medication-candidates/in-memory-medication-candidate-apply-receipt-repository.js";
import { InMemoryMedicationCandidateRunRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-run-repository.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { buildApp } from "../app.js";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "../database/knowledge-reference-catalog-repository.js";
import { PostgresPrescriptionDraftRepository } from "../database/prescription-draft-repository.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { ProposedMedicationCandidate } from "../domain/medication-candidates.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { MedicationCandidateProposer } from "../ports/medication-candidate-proposer.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

const tenantId = "ten_aci0243e";
const clinicId = "cli_aci0243e";
const headers = {
  "x-tenant-id": tenantId,
  "x-clinic-id": clinicId,
  "x-correlation-id": "corr-aci-0243-pg",
};
const RELEASE_ID = "02430000-0243-4243-8243-000000000121";
const INSTRUCTION_ID = "02430000-0243-4243-8243-000000000131";
const CATALOG_ID = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c243";
const ENCOUNTER_ID = "encounter-aci0243";
const PATIENT_ID = "patient-aci0243";

const instructionPayload = {
  id: INSTRUCTION_ID,
  drugCode: "AMOXICILLIN",
  genericName: "合成阿莫西林胶囊",
  approvalNumber: "国药准字H02430021",
  dosageForm: "胶囊剂",
  strength: "0.25g",
  indications: [{ text: "急性扁桃体炎", icd10Code: "J03" }],
  contraindications: [{ text: "青霉素过敏禁用", type: "ALLERGY" }],
  adultDosage: {
    doseAmount: "500",
    doseUnit: "mg",
    route: "oral",
    frequency: "tid",
    minDurationDays: 5,
    maxDurationDays: 7,
  },
  sourceName: "synthetic-aci-0243",
  versionLabel: "v1-synth",
};

describeWithPostgres("ACI-0243 isolated Postgres synthetic closed loop", () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const database = new PostgresSqlDatabase(pool);
  const catalog = new PostgresKnowledgeReferenceCatalogRepository(database);
  const drafts = new PostgresPrescriptionDraftRepository(database);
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
    await catalog.saveStagedRelease({
      release: {
        id: RELEASE_ID,
        tenantId,
        clinicId,
        datasetId: "instruction-aci-0243pg",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "ACI-0243 postgres synthetic release",
        publisher: "synthetic",
        versionLabel: "v1-synth",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "b".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer-aci0243",
        importedAt: "2026-09-19T00:00:00.000Z",
        isPatientRecord: false,
      },
      drugs: [
        {
          id: "02430000-0243-4243-8243-000000000141",
          releaseId: RELEASE_ID,
          tenantId,
          clinicId,
          drugType: "WESTERN",
          genericName: "合成阿莫西林",
          pinyin: null,
          aliases: null,
          approvalNumber: null,
          atcCode: null,
          nedlCode: "SYN-0243-AMOX",
          dosageForm: "胶囊剂",
          strength: "0.25g",
          manufacturer: null,
          dataSource: "NEDL_SYNTHETIC",
          reviewStatus: "DRAFT",
          isPatientRecord: false,
        },
      ],
      audit: {
        id: "02430000-0243-4243-8243-0000000001c1",
        tenantId,
        clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: RELEASE_ID,
        actorId: "importer-aci0243",
        actorRole: "DOCTOR",
        correlationId: "corr-aci-0243-pg",
        datasetId: "instruction-aci-0243pg",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-19T00:00:00.000Z",
      },
    });
  });

  async function resetScope() {
    await database.query(
      `DELETE FROM prescription_draft WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_reference_drug_instruction
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_reference_drug
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_ingestion_audit
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_ingestion_release
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
  }

  function principalFor(
    role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
    id = `${role.toLowerCase()}-aci0243`,
  ): PrincipalResolver {
    const scope = { tenantId, clinicId };
    return {
      resolve: vi.fn().mockResolvedValue({
        id,
        ...(role === "DOCTOR" ? { displayName: "合成测试医师" } : {}),
        roleAssignments: [{ role, ...scope, active: true }],
        clinicMemberships: [{ ...scope, active: true }],
        clinicalQualifications:
          role === "DOCTOR"
            ? [{ type: "PHYSICIAN", ...scope, active: true }]
            : role === "NURSE"
              ? [{ type: "REGISTERED_NURSE", ...scope, active: true }]
              : [],
      }),
    };
  }

  function condition(): ConditionDto {
    return {
      id: "cond-aci0243",
      version: "1",
      encounterId: ENCOUNTER_ID,
      clinicalStatus: "active",
      verificationStatus: "confirmed",
      code: [
        {
          system: "http://hl7.org/fhir/sid/icd-10",
          code: "J03",
          display: "急性扁桃体炎",
        },
      ],
    };
  }

  function gateway(): ClinicalGateway {
    return {
      checkReady: vi.fn().mockResolvedValue(undefined),
      searchPatientCandidates: vi.fn().mockResolvedValue([]),
      getPatientCandidate: vi.fn(),
      registerPatient: vi.fn(),
      startEncounter: vi.fn(),
      getEncounter: vi.fn().mockResolvedValue({
        id: ENCOUNTER_ID,
        patientId: PATIENT_ID,
        status: "in-progress",
        startedAt: "2026-09-19T00:00:00.000Z",
      }),
      getDoctorWorkspace: vi.fn().mockResolvedValue({
        patient: {
          id: PATIENT_ID,
          displayName: "合成患者",
          birthDate: "1990-01-15",
          identityConfirmation: "recorded",
        },
        currentEncounter: {
          id: ENCOUNTER_ID,
          patientId: PATIENT_ID,
          status: "in-progress",
          startedAt: "2026-09-19T00:00:00.000Z",
        },
        clinicId,
        history: [],
      }),
      syncFormalMedicationRequest: vi.fn().mockResolvedValue({
        medicationRequestIds: ["mr-aci0243-pg"],
      }),
    };
  }

  function records(): ClinicalRecordGateway {
    return {
      assertPatientScope: vi.fn().mockResolvedValue(undefined),
      assertEncounterScope: vi.fn().mockResolvedValue({
        patientId: PATIENT_ID,
      }),
      assertCareRelationship: vi.fn().mockResolvedValue(undefined),
      listVitalSigns: vi.fn().mockResolvedValue([]),
      readVitalSign: vi.fn(),
      createVitalSign: vi.fn(),
      correctVitalSign: vi.fn(),
      listAllergies: vi.fn().mockResolvedValue([]),
      listConditions: vi.fn().mockResolvedValue([condition()]),
      listMedicationRequests: vi.fn().mockResolvedValue([]),
      listSafetyObservations: vi.fn().mockResolvedValue([]),
      createCondition: vi.fn(),
      readAllergy: vi.fn(),
      createAllergy: vi.fn(),
      verifyAllergy: vi.fn(),
      correctAllergy: vi.fn(),
      findVitalSignByIdempotencyReference: vi.fn(),
      findConditionByIdempotencyReference: vi.fn(),
      findAllergyByIdempotencyReference: vi.fn(),
      createSafetyObservation: vi
        .fn()
        .mockRejectedValue(
          new Error("not exercised by this synthetic fixture"),
        ),
      confirmNoKnownAllergy: vi
        .fn()
        .mockRejectedValue(
          new Error("not exercised by this synthetic fixture"),
        ),
    };
  }

  function catalogItem(): DrugCatalogItem {
    return {
      id: CATALOG_ID,
      name: "阿莫西林胶囊",
      genericName: "阿莫西林",
      clinicalCode: "AMOXICILLIN",
      baseStockUnit: "capsule",
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: "2026-09-19T00:00:00.000Z",
      updatedAt: "2026-09-19T00:00:00.000Z",
      doseProfile: {
        strengthAmount: "500",
        strengthUnit: "mg",
        dispensingUnit: "capsule",
      },
    };
  }

  function drugCatalogReader(): DrugCatalogReader {
    const item = catalogItem();
    return {
      search: vi.fn().mockResolvedValue([item]),
      findById: vi.fn().mockResolvedValue(item),
    };
  }

  function safetyProvider(): SafetyRulePackProvider {
    return {
      getActivePack: vi.fn().mockResolvedValue(createClinicP0CoreRulePack()),
    };
  }

  function proposer(): MedicationCandidateProposer {
    const items: ProposedMedicationCandidate[] = [
      {
        candidateId: "l4:amox-aci0243",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        catalogItemId: CATALOG_ID,
        evidence: [],
      },
    ];
    return {
      id: "test-proposer",
      version: "test-proposer",
      liveLlm: false,
      propose: vi.fn().mockResolvedValue(items),
    };
  }

  function appWith(overrides: Parameters<typeof buildApp>[0] = {}): {
    app: ReturnType<typeof buildApp>;
    clinicalGateway: ClinicalGateway;
  } {
    const audit = new InMemoryMedicationCandidateAuditRepository();
    const receipts = new InMemoryMedicationCandidateApplyReceiptRepository();
    const clinicalGateway = gateway();
    const app = buildApp({
      principalResolver: principalFor("DOCTOR", "reviewer-aci0243"),
      clinicalGateway,
      clinicalRecordGateway: records(),
      safetyRulePackProvider: safetyProvider(),
      knowledgeReferenceCatalogRepository: catalog,
      prescriptionDraftRepository: drafts,
      // Reuse the synthetic closed-loop note port; no draft is an unknown fact,
      // never evidence of absent allergy. The existing safety evaluation remains.
      encounterNoteRepository: {
        findDraft: vi.fn().mockResolvedValue(undefined),
        findDraftSummaries: vi.fn().mockResolvedValue([]),
        saveDraft: vi.fn(),
        confirmNote: vi.fn(),
        correctNote: vi.fn(),
        listRevisions: vi.fn().mockResolvedValue([]),
      },
      medicationCandidateAuditRepository: audit,
      medicationCandidateRunRepository:
        new InMemoryMedicationCandidateRunRepository(),
      medicationCandidateApplyReceiptRepository: receipts,
      medicationCandidateApplyWriter:
        new InMemoryMedicationCandidateApplyWriter({ receipts, drafts, audit }),
      medicationCandidateProposer: proposer(),
      drugCatalogReader: drugCatalogReader(),
      prescriptionSafetyAuditRepository: {
        recordEvaluation: vi.fn().mockResolvedValue(undefined),
      },
      clinicalRecordAuditRepository: {
        append: vi.fn().mockResolvedValue(undefined),
      },
      clinicalAuditOperationKey: "test-audit-key",
      now: () => new Date("2026-09-19T00:00:00.000Z"),
      ...overrides,
    });
    apps.push(app);
    return { app, clinicalGateway };
  }

  it("publishes labeled synthetic knowledge, apply stays draft, explicit sign writes MedicationRequest", async () => {
    const importer = appWith({
      principalResolver: principalFor("DOCTOR", "importer-aci0243"),
    });
    const imported = await importer.app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions`,
      headers,
      payload: {
        instructions: [instructionPayload],
        auditId: "02430000-0243-4243-8243-0000000001c2",
      },
    });
    expect(imported.statusCode).toBe(201);

    const { app, clinicalGateway } = appWith();
    const reviewedInstruction = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
      headers,
      payload: {
        instructionId: INSTRUCTION_ID,
        reviewStatus: "APPROVED",
        auditId: "02430000-0243-4243-8243-0000000001c4",
      },
    });
    expect(reviewedInstruction.statusCode).toBe(200);
    const reviewedRelease = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
      headers,
      payload: {
        decision: "APPROVE",
        auditId: "02430000-0243-4243-8243-0000000001c5",
      },
    });
    expect(reviewedRelease.statusCode).toBe(200);
    const published = await app.inject({
      method: "POST",
      url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
      headers,
      payload: { auditId: "02430000-0243-4243-8243-0000000001c6" },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().data.release).toMatchObject({
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      licenseKind: "SYNTHETIC_TEST_ONLY",
    });
    expect(published.json().data.release.sourceKind).not.toBe(
      "FIRST_PARTY_LICENSED",
    );

    const generated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates`,
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const candidate = generated
      .json()
      .data.candidates.find(
        (row: { code: string }) => row.code === "AMOXICILLIN",
      );
    expect(candidate?.instructionStatus).toBe("CONFIRMED");

    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/${candidate.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "l4-aci0243-published" },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.signed).toBe(false);
    expect(applied.json().data.draftOnly).toBe(true);
    expect(clinicalGateway.syncFormalMedicationRequest).not.toHaveBeenCalled();

    const persisted = await drafts.findDraft({
      context: { tenantId, clinicId },
      encounterId: ENCOUNTER_ID,
      patientId: PATIENT_ID,
    });
    expect(persisted?.status).toBe("DRAFT_AI_GENERATED");
    expect(persisted?.provenance.sourceType).toBe("AI_GENERATED");

    const evaluated = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/prescription-draft/evaluate`,
      headers,
      payload: {},
    });
    expect(evaluated.statusCode).toBe(200);
    const overall = evaluated.json().data.evaluation.overallOutcome;
    const signed = await app.inject({
      method: "POST",
      url: `/v1/encounters/${ENCOUNTER_ID}/prescription-sign`,
      headers: { ...headers, "idempotency-key": "aci0243-pg-sign" },
      payload:
        overall === "PASS"
          ? {}
          : {
              acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
              acknowledgmentText:
                "已知晓合成闭环隔离库安全检查未完成或未覆盖全部族",
            },
    });
    expect(signed.statusCode, signed.json().error?.code).toBe(200);
    expect(clinicalGateway.syncFormalMedicationRequest).toHaveBeenCalledTimes(
      1,
    );
    const afterSign = await drafts.findDraft({
      context: { tenantId, clinicId },
      encounterId: ENCOUNTER_ID,
      patientId: PATIENT_ID,
    });
    expect(afterSign?.status).toBe("SIGNED");
    expect(afterSign?.medicationRequestIds).toEqual(["mr-aci0243-pg"]);
  });
});
