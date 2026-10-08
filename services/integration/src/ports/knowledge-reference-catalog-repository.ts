import type { ClinicMedicineType } from "../domain/clinic-medical-profile.js";
import type {
  ClinicAuthoredHerbIdentity,
  ClinicFormulaOperationReceipt,
  ClinicFormulaWriteIntent,
} from "../domain/knowledge-clinic-formula.js";
import type {
  KnowledgeReviewIdentityRow,
  KnowledgeReviewReleaseRecord,
  KnowledgeReviewStatus,
} from "../domain/knowledge-review.js";
import type {
  KnowledgeIngestionAuditRecord,
  KnowledgeReferenceDrugRecord,
  KnowledgeReferenceReleaseRecord,
} from "../domain/knowledge-western-ingestion.js";
import type {
  KnowledgeAcupointRecord,
  KnowledgeClassicTextRecord,
  KnowledgeHerbRecord,
  KnowledgeTcmDiagnosisCodeRecord,
  KnowledgeTcmFormulaRecord,
} from "../domain/knowledge-tcm-ingestion.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";

export interface RegisterClinicFormulaIntentInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  auditId: string;
  releaseId: string;
  payloadHash: string;
  formulaCode: string;
  formulaName: string;
  correlationId: string;
  recordedAt: string;
}

export interface SaveClinicAuthoredFormulaInput {
  release: KnowledgeReferenceReleaseRecord;
  formula: KnowledgeTcmFormulaRecord;
  audit: KnowledgeIngestionAuditRecord;
  payloadHash: string;
  actorId: string;
  herbSources: ClinicAuthoredHerbIdentity[];
  readMedicineType: () => Promise<{
    configured: boolean;
    medicineType: ClinicMedicineType | null;
  } | null>;
}

export interface KnowledgeReferenceCatalogRepository {
  listReleaseContent(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{ tenantId: string; clinicId: string; contentSha256: string }>
  >;
  saveStagedRelease(input: {
    release: KnowledgeReferenceReleaseRecord;
    drugs?: KnowledgeReferenceDrugRecord[];
    herbs?: KnowledgeHerbRecord[];
    formulas?: KnowledgeTcmFormulaRecord[];
    classicTexts?: KnowledgeClassicTextRecord[];
    diagnosisCodes?: KnowledgeTcmDiagnosisCodeRecord[];
    acupoints?: KnowledgeAcupointRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  persistAudit(audit: KnowledgeIngestionAuditRecord): Promise<void>;
  listReleases(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeReviewReleaseRecord[]>;
  getRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReviewReleaseRecord | null>;
  listIdentityRows(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
    reviewStatus?: KnowledgeReviewStatus;
  }): Promise<KnowledgeReviewIdentityRow[]>;
  listActiveDatasets(scope: { tenantId: string; clinicId: string }): Promise<
    Array<{
      tenantId: string;
      clinicId: string;
      datasetId: string;
      status: string;
    }>
  >;
  saveReviewedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  savePublishedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  saveRevokedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  listDrugs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReferenceDrugRecord[]>;
  listAudits(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeIngestionAuditRecord[]>;
  listFormulas(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeTcmFormulaRecord[]>;
  listHerbs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeHerbRecord[]>;
  registerClinicFormulaIntent(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<
    | { kind: "proceed" }
    | { kind: "replay"; receipt: ClinicFormulaOperationReceipt }
    | { kind: "unknown"; receipt: ClinicFormulaOperationReceipt }
  >;
  findClinicFormulaPendingWrite(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ClinicFormulaWriteIntent | null>;
  findOwnClinicFormulaLatestReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
  }): Promise<ClinicFormulaOperationReceipt | null>;
  findClinicFormulaReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<ClinicFormulaOperationReceipt | null>;
  saveClinicAuthoredFormula(
    input: SaveClinicAuthoredFormulaInput,
  ): Promise<{ replayed: boolean }>;
  markClinicFormulaOutcomeUnknown(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<void>;
  confirmClinicFormulaAbsent(
    input: RegisterClinicFormulaIntentInput & {
      actorRole: string;
    },
  ): Promise<ClinicFormulaOperationReceipt>;
  clearClinicFormulaIntent(scope: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<void>;
  saveDrugInstructions(input: {
    releaseId: string;
    tenantId: string;
    clinicId: string;
    instructions: readonly StructuredDrugInstruction[];
    audit?: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  findActiveDrugInstruction(scope: {
    tenantId: string;
    clinicId: string;
    drugCode: string;
  }): Promise<StructuredDrugInstruction | null>;
  listDrugInstructionsByRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<StructuredDrugInstruction[]>;
  reviewDrugInstruction(input: {
    instructionId: string;
    releaseId: string;
    tenantId: string;
    clinicId: string;
    reviewStatus: "APPROVED" | "REJECTED";
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<StructuredDrugInstruction>;
}
