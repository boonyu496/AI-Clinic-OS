import type {
  ClinicProductInstructionClinicalScopeAuthoritySnapshot,
  ClinicProductInstructionClinicalScopeDecision,
  ClinicProductInstructionClinicalScopeDecisionReceipt,
  PublicClinicProductInstructionClinicalScope,
} from "../domain/clinic-product-instruction-clinical-scope.js";

export type ClinicProductInstructionClinicalScopeStoreFailure = {
  ok: false;
  code: string;
  message: string;
};

export interface ClinicProductInstructionClinicalScopeGetInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  now?: Date;
}

export interface ClinicProductInstructionClinicalScopeDecideInput {
  operationId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerReference: string;
  correlationId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  decision: ClinicProductInstructionClinicalScopeDecision;
  expectedRevision: number;
  expectedMappingRevision: number | null;
  expectedInstructionStructuredContentSha256: string | null;
  expectedReviewedBy: string | null;
  expectedReviewedAt: string | null;
  indicationIcd10Codes: readonly string[] | null;
  now?: Date;
}

export type ClinicProductInstructionClinicalScopeGetResult =
  | {
      ok: true;
      scope: PublicClinicProductInstructionClinicalScope;
      authoritySnapshot: ClinicProductInstructionClinicalScopeAuthoritySnapshot | null;
    }
  | ClinicProductInstructionClinicalScopeStoreFailure;

export type ClinicProductInstructionClinicalScopeDecideResult =
  | {
      ok: true;
      replayed: boolean;
      decisionReceipt: ClinicProductInstructionClinicalScopeDecisionReceipt;
      currentScope: PublicClinicProductInstructionClinicalScope;
    }
  | ClinicProductInstructionClinicalScopeStoreFailure;

/**
 * Durable clinic instruction clinical scope. Production SQL only;
 * no in-memory production fallback. Does not own parent adoption store.
 */
export interface ClinicProductInstructionClinicalScopeStore {
  getScope(
    input: ClinicProductInstructionClinicalScopeGetInput,
  ): Promise<ClinicProductInstructionClinicalScopeGetResult>;
  decide(
    input: ClinicProductInstructionClinicalScopeDecideInput,
  ): Promise<ClinicProductInstructionClinicalScopeDecideResult>;
}
