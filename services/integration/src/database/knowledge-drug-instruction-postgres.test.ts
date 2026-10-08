import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./knowledge-reference-catalog-repository.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeIngestionAuditRecord } from "../domain/knowledge-western-ingestion.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

const tenantId = "ten_aci0239";
const clinicId = "cli_aci0239";
const otherClinicId = "cli_aci0239b";
const releaseId = "02390000-0239-4239-8239-000000000001";
const instructionId = "02390000-0239-4239-8239-000000000011";
const otherReleaseId = "02390000-0239-4239-8239-000000000002";
const otherInstructionId = "02390000-0239-4239-8239-000000000012";
const actorId = "doctor-aci0239";

function failKnowledgeAuditWrites(
  database: TransactionalSqlExecutor,
): TransactionalSqlExecutor {
  return {
    query: (text, values) => database.query(text, values),
    transaction: (work) =>
      database.transaction((transaction) =>
        work({
          query: (text, values) => {
            if (
              String(text).includes("INSERT INTO knowledge_ingestion_audit")
            ) {
              throw new Error("synthetic knowledge audit failure");
            }
            return transaction.query(text, values);
          },
        }),
      ),
  };
}

function instruction(
  overrides: Partial<StructuredDrugInstruction> = {},
): StructuredDrugInstruction {
  return {
    id: instructionId,
    releaseId,
    tenantId,
    clinicId,
    drugCode: "SYN-0239-AMOX",
    genericName: "合成阿莫西林",
    approvalNumber: "国药准字H02390001",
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
    },
    sourceName: "synthetic-aci-0239",
    versionLabel: "v1-synth",
    reviewStatus: "DRAFT",
    ...overrides,
  };
}

function audit(
  overrides: Partial<KnowledgeIngestionAuditRecord> = {},
): KnowledgeIngestionAuditRecord {
  return {
    id: "02390000-0239-4239-8239-0000000000a1",
    tenantId,
    clinicId,
    eventType: "KNOWLEDGE_RELEASE_IMPORTED",
    releaseId,
    actorId,
    actorRole: "DOCTOR",
    correlationId: "corr-aci-0239",
    datasetId: "instruction-aci-0239",
    contentSha256: "b".repeat(64),
    rowCount: 1,
    failureCode: null,
    recordedAt: "2026-09-19T00:00:00.000Z",
    ...overrides,
  };
}

describeWithPostgres(
  "Postgres drug instruction 0059 vertical (ACI-0239)",
  () => {
    const pool = new Pool({ connectionString: testDatabaseUrl });
    const database = new PostgresSqlDatabase(pool);
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );

    async function resetClinic(targetClinicId = clinicId) {
      await database.query(
        `DELETE FROM knowledge_reference_drug_instruction
        WHERE tenant_id = $1 AND clinic_id = $2`,
        [tenantId, targetClinicId],
      );
      await database.query(
        `DELETE FROM knowledge_ingestion_audit
        WHERE tenant_id = $1 AND clinic_id = $2`,
        [tenantId, targetClinicId],
      );
      await database.query(
        `DELETE FROM knowledge_ingestion_release
        WHERE tenant_id = $1 AND clinic_id = $2`,
        [tenantId, targetClinicId],
      );
    }

    async function seedStagedRelease(
      targetClinicId = clinicId,
      targetReleaseId = releaseId,
    ) {
      const otherClinic = targetClinicId !== clinicId;
      await repository.saveStagedRelease({
        release: {
          id: targetReleaseId,
          tenantId,
          clinicId: targetClinicId,
          datasetId: "instruction-aci-0239",
          sourceKind: "SYNTHETIC_TEST_ONLY",
          title: "ACI-0239 synthetic instruction release",
          publisher: "synthetic",
          versionLabel: "v1-synth",
          licenseKind: "SYNTHETIC_TEST_ONLY",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: otherClinic ? "d".repeat(64) : "c".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "importer-aci0239",
          importedAt: "2026-09-19T00:00:00.000Z",
          isPatientRecord: false,
        },
        audit: audit({
          id: otherClinic
            ? "02390000-0239-4239-8239-0000000000a2"
            : "02390000-0239-4239-8239-0000000000a1",
          clinicId: targetClinicId,
          releaseId: targetReleaseId,
          contentSha256: otherClinic ? "d".repeat(64) : "c".repeat(64),
        }),
      });
    }

    async function publishApprovedInstruction(input: {
      targetClinicId: string;
      targetReleaseId: string;
      targetInstructionId: string;
      reviewAuditId: string;
      reviewedAuditId: string;
      publishedAuditId: string;
    }) {
      await seedStagedRelease(input.targetClinicId, input.targetReleaseId);
      await repository.saveDrugInstructions({
        releaseId: input.targetReleaseId,
        tenantId,
        clinicId: input.targetClinicId,
        instructions: [
          instruction({
            id: input.targetInstructionId,
            releaseId: input.targetReleaseId,
            clinicId: input.targetClinicId,
          }),
        ],
      });
      await repository.reviewDrugInstruction({
        instructionId: input.targetInstructionId,
        releaseId: input.targetReleaseId,
        tenantId,
        clinicId: input.targetClinicId,
        reviewStatus: "APPROVED",
        audit: audit({
          id: input.reviewAuditId,
          clinicId: input.targetClinicId,
          releaseId: input.targetReleaseId,
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
        }),
      });
      const staged = await repository.getRelease({
        tenantId,
        clinicId: input.targetClinicId,
        releaseId: input.targetReleaseId,
      });
      expect(staged).toBeTruthy();
      await repository.saveReviewedRelease({
        release: {
          ...staged!,
          reviewStatus: "APPROVED",
          reviewedBy: actorId,
          reviewedAt: "2026-09-19T00:01:00.000Z",
        },
        audit: audit({
          id: input.reviewedAuditId,
          clinicId: input.targetClinicId,
          releaseId: input.targetReleaseId,
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
        }),
      });
      await repository.savePublishedRelease({
        release: {
          ...staged!,
          status: "ACTIVE",
          reviewStatus: "APPROVED",
        },
        audit: audit({
          id: input.publishedAuditId,
          clinicId: input.targetClinicId,
          releaseId: input.targetReleaseId,
          eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
        }),
      });
    }

    beforeEach(async () => {
      await resetClinic(clinicId);
      await resetClinic(otherClinicId);
    });

    afterAll(async () => {
      await resetClinic(clinicId);
      await resetClinic(otherClinicId);
      await pool.end();
    });

    it("keeps DRAFT instructions out of active reads until physician review and ACTIVE release", async () => {
      await seedStagedRelease();
      await repository.saveDrugInstructions({
        releaseId,
        tenantId,
        clinicId,
        instructions: [instruction()],
        audit: audit({
          id: "02390000-0239-4239-8239-0000000000a3",
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        }),
      });

      await expect(
        repository.findActiveDrugInstruction({
          tenantId,
          clinicId,
          drugCode: "SYN-0239-AMOX",
        }),
      ).resolves.toBeNull();

      const reviewed = await repository.reviewDrugInstruction({
        instructionId,
        releaseId,
        tenantId,
        clinicId,
        reviewStatus: "APPROVED",
        audit: audit({
          id: "02390000-0239-4239-8239-0000000000a4",
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
        }),
      });
      expect(reviewed.reviewStatus).toBe("APPROVED");

      await expect(
        repository.findActiveDrugInstruction({
          tenantId,
          clinicId,
          drugCode: "SYN-0239-AMOX",
        }),
      ).resolves.toBeNull();

      const staged = await repository.getRelease({
        tenantId,
        clinicId,
        releaseId,
      });
      expect(staged).toBeTruthy();
      await repository.saveReviewedRelease({
        release: {
          ...staged!,
          reviewStatus: "APPROVED",
          reviewedBy: actorId,
          reviewedAt: "2026-09-19T00:01:00.000Z",
        },
        audit: audit({
          id: "02390000-0239-4239-8239-0000000000a5",
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
        }),
      });
      await repository.savePublishedRelease({
        release: {
          ...staged!,
          status: "ACTIVE",
          reviewStatus: "APPROVED",
        },
        audit: audit({
          id: "02390000-0239-4239-8239-0000000000a6",
          eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
        }),
      });

      const active = await repository.findActiveDrugInstruction({
        tenantId,
        clinicId,
        drugCode: "SYN-0239-AMOX",
      });
      expect(active?.reviewStatus).toBe("APPROVED");
      expect(active?.adultDosage.minDurationDays).toBe(5);
      expect(active?.clinicId).toBe(clinicId);
    });

    it("rejects a second same-scope drug_code as an upsert, not a second identity row", async () => {
      await seedStagedRelease();
      await repository.saveDrugInstructions({
        releaseId,
        tenantId,
        clinicId,
        instructions: [instruction()],
      });
      await repository.saveDrugInstructions({
        releaseId,
        tenantId,
        clinicId,
        instructions: [instruction({ genericName: "合成阿莫西林-修订" })],
      });
      const listed = await repository.listDrugInstructionsByRelease({
        tenantId,
        clinicId,
        releaseId,
      });
      expect(listed).toHaveLength(1);
      expect(listed[0]?.genericName).toBe("合成阿莫西林-修订");
    });

    it("does not treat another clinic's APPROVED instruction as this clinic's active label", async () => {
      await publishApprovedInstruction({
        targetClinicId: otherClinicId,
        targetReleaseId: otherReleaseId,
        targetInstructionId: otherInstructionId,
        reviewAuditId: "02390000-0239-4239-8239-0000000000b1",
        reviewedAuditId: "02390000-0239-4239-8239-0000000000b2",
        publishedAuditId: "02390000-0239-4239-8239-0000000000b3",
      });

      const otherActive = await repository.findActiveDrugInstruction({
        tenantId,
        clinicId: otherClinicId,
        drugCode: "SYN-0239-AMOX",
      });
      expect(otherActive?.reviewStatus).toBe("APPROVED");
      expect(otherActive?.clinicId).toBe(otherClinicId);
      expect(otherActive?.releaseId).toBe(otherReleaseId);

      await expect(
        repository.findActiveDrugInstruction({
          tenantId,
          clinicId,
          drugCode: "SYN-0239-AMOX",
        }),
      ).resolves.toBeNull();
    });

    it("rolls instruction review back to DRAFT when the audit insert fails", async () => {
      await seedStagedRelease();
      await repository.saveDrugInstructions({
        releaseId,
        tenantId,
        clinicId,
        instructions: [instruction()],
      });

      const failing = new PostgresKnowledgeReferenceCatalogRepository(
        failKnowledgeAuditWrites(database),
      );
      await expect(
        failing.reviewDrugInstruction({
          instructionId,
          releaseId,
          tenantId,
          clinicId,
          reviewStatus: "APPROVED",
          audit: audit({
            id: "02390000-0239-4239-8239-0000000000a7",
            eventType: "KNOWLEDGE_RELEASE_APPROVED",
          }),
        }),
      ).rejects.toThrow(/synthetic knowledge audit failure/);

      const listed = await repository.listDrugInstructionsByRelease({
        tenantId,
        clinicId,
        releaseId,
      });
      expect(listed[0]?.reviewStatus).toBe("DRAFT");
    });
  },
);
