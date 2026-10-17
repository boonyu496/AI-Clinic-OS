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
import {
  InMemoryMedicationCandidateApplyReceiptRepository,
  InMemoryMedicationCandidateApplyWriter,
} from "../adapters/medication-candidates/in-memory-medication-candidate-apply-receipt-repository.js";
import { InMemoryMedicationCandidateAuditRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-audit-repository.js";
import { InMemoryMedicationCandidateRunRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-run-repository.js";
import { buildApp } from "../app.js";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "../database/knowledge-reference-catalog-repository.js";
import { PostgresPrescriptionDraftRepository } from "../database/prescription-draft-repository.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { ProposedMedicationCandidate } from "../domain/medication-candidates.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { MedicationCandidateProposer } from "../ports/medication-candidate-proposer.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

const tenantId = "ten_aci0239v";
const clinicId = "cli_aci0239v";
const headers = {
  "x-tenant-id": tenantId,
  "x-clinic-id": clinicId,
  "x-correlation-id": "corr-aci-0239-vertical",
};
const RELEASE_ID = "02390000-0239-4239-8239-000000000021";
const INSTRUCTION_ID = "02390000-0239-4239-8239-000000000031";
const CATALOG_ID = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c139";
const ENCOUNTER_ID = "encounter-aci0239";
const PATIENT_ID = "patient-aci0239";

const instructionPayload = {
  id: INSTRUCTION_ID,
  drugCode: "AMOXICILLIN",
  genericName: "合成阿莫西林胶囊",
  approvalNumber: "国药准字H02390021",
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
  sourceName: "synthetic-aci-0239",
  versionLabel: "v1-synth",
};

describeWithPostgres(
  "ACI-0239 isolated Postgres ingest-review-publish-candidate-draft",
  () => {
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
          datasetId: "instruction-aci-0239v",
          sourceKind: "SYNTHETIC_TEST_ONLY",
          title: "ACI-0239 vertical synthetic release",
          publisher: "synthetic",
          versionLabel: "v1-synth",
          licenseKind: "SYNTHETIC_TEST_ONLY",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "e".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "importer-aci0239",
          importedAt: "2026-09-19T00:00:00.000Z",
          isPatientRecord: false,
        },
        drugs: [
          {
            id: "02390000-0239-4239-8239-000000000041",
            releaseId: RELEASE_ID,
            tenantId,
            clinicId,
            drugType: "WESTERN",
            genericName: "合成阿莫西林",
            pinyin: null,
            aliases: null,
            approvalNumber: null,
            atcCode: null,
            nedlCode: "SYN-0239-AMOX",
            dosageForm: "胶囊剂",
            strength: "0.25g",
            manufacturer: null,
            dataSource: "NEDL_SYNTHETIC",
            reviewStatus: "DRAFT",
            isPatientRecord: false,
          },
        ],
        audit: {
          id: "02390000-0239-4239-8239-0000000000c1",
          tenantId,
          clinicId,
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId: RELEASE_ID,
          actorId: "importer-aci0239",
          actorRole: "DOCTOR",
          correlationId: "corr-aci-0239-vertical",
          datasetId: "instruction-aci-0239v",
          contentSha256: "e".repeat(64),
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
      id = `${role.toLowerCase()}-aci0239`,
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
              : role === "NURSE"
                ? [{ type: "REGISTERED_NURSE", ...scope, active: true }]
                : [],
        }),
      };
    }

    function condition(): ConditionDto {
      return {
        id: "cond-aci0239",
        version: "1",
        encounterId: ENCOUNTER_ID,
        clinicalStatus: "active",
        verificationStatus: "confirmed",
        code: [
          {
            system: "http://snomed.info/sct",
            code: "54150009",
            display: "上呼吸道感染",
          },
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
        syncFormalMedicationRequest: vi.fn(),
      };
    }

    function records(
      overrides: Partial<ClinicalRecordGateway> = {},
    ): ClinicalRecordGateway {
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
        ...overrides,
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

    function drugCatalogReader(item = catalogItem()): DrugCatalogReader {
      return {
        search: vi.fn().mockResolvedValue([item]),
        findById: vi.fn().mockResolvedValue(item),
      };
    }

    function safetyProvider(): SafetyRulePackProvider {
      const pack = createClinicP0CoreRulePack();
      return { getActivePack: vi.fn().mockResolvedValue(pack) };
    }

    function proposer(): MedicationCandidateProposer {
      const items: ProposedMedicationCandidate[] = [
        {
          candidateId: "l4:amox-aci0239",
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

    function appWith(
      overrides: Parameters<typeof buildApp>[0] = {},
    ): ReturnType<typeof buildApp> {
      const audit =
        overrides.medicationCandidateAuditRepository ??
        new InMemoryMedicationCandidateAuditRepository();
      const receipts =
        overrides.medicationCandidateApplyReceiptRepository ??
        new InMemoryMedicationCandidateApplyReceiptRepository();
      const draftRepository = overrides.prescriptionDraftRepository ?? drafts;
      const app = buildApp({
        principalResolver: principalFor("DOCTOR", "reviewer-aci0239"),
        clinicalGateway: gateway(),
        clinicalRecordGateway: records(),
        safetyRulePackProvider: safetyProvider(),
        knowledgeReferenceCatalogRepository: catalog,
        prescriptionDraftRepository: draftRepository,
        medicationCandidateAuditRepository: audit,
        medicationCandidateApplyReceiptRepository: receipts,
        medicationCandidateApplyWriter:
          new InMemoryMedicationCandidateApplyWriter({
            receipts,
            drafts: draftRepository,
            audit,
          }),
        medicationCandidateRunRepository:
          new InMemoryMedicationCandidateRunRepository(),
        medicationCandidateProposer: proposer(),
        drugCatalogReader: drugCatalogReader(),
        ...overrides,
      });
      apps.push(app);
      return app;
    }

    async function importDraftInstruction(app: ReturnType<typeof buildApp>) {
      const imported = await app.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions`,
        headers,
        payload: {
          instructions: [instructionPayload],
          auditId: "02390000-0239-4239-8239-0000000000c2",
        },
      });
      expect(imported.statusCode).toBe(201);
      const listed = await catalog.listDrugInstructionsByRelease({
        tenantId,
        clinicId,
        releaseId: RELEASE_ID,
      });
      expect(listed).toHaveLength(1);
      expect(listed[0]?.reviewStatus).toBe("DRAFT");
    }

    it("keeps unpublished instructions off L4 apply and rejects nurse review", async () => {
      const importerApp = appWith({
        principalResolver: principalFor("DOCTOR", "importer-aci0239"),
      });
      await importDraftInstruction(importerApp);

      const nurseApp = appWith({
        principalResolver: principalFor("NURSE", "nurse-aci0239"),
      });
      const nurseReview = await nurseApp.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
        headers,
        payload: {
          instructionId: INSTRUCTION_ID,
          reviewStatus: "APPROVED",
          auditId: "02390000-0239-4239-8239-0000000000c3",
        },
      });
      expect(nurseReview.statusCode).toBe(403);

      const doctorApp = appWith();
      const generated = await doctorApp.inject({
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
      expect(candidate?.instructionStatus).toBe("NOT_ESTABLISHED");

      const applied = await doctorApp.inject({
        method: "POST",
        url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/${candidate.candidateId}/apply`,
        headers: { ...headers, "idempotency-key": "l4-aci0239-unpublished" },
      });
      expect(applied.statusCode).toBe(409);
      await expect(
        drafts.findDraft({
          context: { tenantId, clinicId },
          encounterId: ENCOUNTER_ID,
          patientId: PATIENT_ID,
        }),
      ).resolves.toBeUndefined();
    });

    it("imports, physician-reviews, publishes, generates L4, and applies onto a Postgres draft", async () => {
      const importerApp = appWith({
        principalResolver: principalFor("DOCTOR", "importer-aci0239"),
      });
      await importDraftInstruction(importerApp);

      const reviewerApp = appWith({
        principalResolver: principalFor("DOCTOR", "reviewer-aci0239"),
      });
      const reviewedInstruction = await reviewerApp.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/drug-instructions/review`,
        headers,
        payload: {
          instructionId: INSTRUCTION_ID,
          reviewStatus: "APPROVED",
          auditId: "02390000-0239-4239-8239-0000000000c4",
        },
      });
      expect(reviewedInstruction.statusCode).toBe(200);

      const reviewedRelease = await reviewerApp.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
        headers,
        payload: {
          decision: "APPROVE",
          auditId: "02390000-0239-4239-8239-0000000000c5",
        },
      });
      expect(reviewedRelease.statusCode).toBe(200);

      const published = await reviewerApp.inject({
        method: "POST",
        url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
        headers,
        payload: { auditId: "02390000-0239-4239-8239-0000000000c6" },
      });
      expect(published.statusCode).toBe(200);
      expect(published.json().data.release).toMatchObject({
        status: "ACTIVE",
        reviewStatus: "APPROVED",
      });

      const generated = await reviewerApp.inject({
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

      const applied = await reviewerApp.inject({
        method: "POST",
        url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/${candidate.candidateId}/apply`,
        headers: { ...headers, "idempotency-key": "l4-aci0239-published" },
      });
      expect(applied.statusCode).toBe(200);

      const persisted = await drafts.findDraft({
        context: { tenantId, clinicId },
        encounterId: ENCOUNTER_ID,
        patientId: PATIENT_ID,
      });
      expect(persisted?.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "5",
          }),
        ]),
      );

      const lostRuns = new InMemoryMedicationCandidateRunRepository();
      const restarted = appWith({
        medicationCandidateRunRepository: lostRuns,
      });
      const replay = await restarted.inject({
        method: "POST",
        url: `/v1/encounters/${ENCOUNTER_ID}/medication-candidates/${candidate.candidateId}/apply`,
        headers: { ...headers, "idempotency-key": "l4-aci0239-restart" },
      });
      expect(replay.statusCode).toBe(404);
      expect(replay.json().error.code).toBe("MEDICATION_CANDIDATE_NOT_FOUND");
    });
  },
);
