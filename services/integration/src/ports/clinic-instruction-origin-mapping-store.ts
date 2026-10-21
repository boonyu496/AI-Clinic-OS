import type {
  ClinicInstructionOriginMappingDecision,
  ClinicInstructionOriginMappingDecisionReceipt,
  PublicClinicInstructionOriginMapping,
} from "../domain/clinic-instruction-origin-mapping.js";

export type ClinicInstructionOriginMappingStoreFailure = {
  ok: false;
  code: string;
  message: string;
};

export interface ClinicInstructionOriginMappingGetInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  now?: Date;
}

export interface ClinicInstructionOriginMappingDecideInput {
  operationId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerReference: string;
  correlationId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  decision: ClinicInstructionOriginMappingDecision;
  expectedRevision: number;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  now?: Date;
}

export type ClinicInstructionOriginMappingGetResult =
  | {
      ok: true;
      mapping: PublicClinicInstructionOriginMapping;
    }
  | ClinicInstructionOriginMappingStoreFailure;

export type ClinicInstructionOriginMappingDecideResult =
  | {
      ok: true;
      replayed: boolean;
      decisionReceipt: ClinicInstructionOriginMappingDecisionReceipt;
      currentMapping: PublicClinicInstructionOriginMapping;
    }
  | ClinicInstructionOriginMappingStoreFailure;

/**
 * Durable instruction→platform origin mapping. Production SQL only;
 * no in-memory production fallback.
 */
export interface ClinicInstructionOriginMappingStore {
  getMapping(
    input: ClinicInstructionOriginMappingGetInput,
  ): Promise<ClinicInstructionOriginMappingGetResult>;
  decide(
    input: ClinicInstructionOriginMappingDecideInput,
  ): Promise<ClinicInstructionOriginMappingDecideResult>;
}
