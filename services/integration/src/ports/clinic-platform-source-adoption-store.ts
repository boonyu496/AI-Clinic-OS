import type {
  ClinicPlatformSourceAdoptionCatalogKind,
  ClinicPlatformSourceAdoptionDecision,
  ClinicPlatformSourceAdoptionDecisionReceipt,
  ClinicPlatformSourceAdoptionStatus,
  PublicClinicPlatformSourceAdoption,
} from "../domain/clinic-platform-source-adoption.js";
import type { PublicPlatformProductInstructionVersion } from "../domain/clinic-platform-product-instruction-adoption.js";
import type { ClinicInstructionOriginMappingStore } from "./clinic-instruction-origin-mapping-store.js";
import type { ClinicProductInstructionClinicalScopeStore } from "./clinic-product-instruction-clinical-scope-store.js";

export interface ClinicPlatformSourceAdoptionListInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  catalogKind?: ClinicPlatformSourceAdoptionCatalogKind;
  now?: Date;
}

export interface ClinicPlatformSourceAdoptionDecideInput {
  operationId: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  practitionerReference: string;
  correlationId: string;
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  decision: ClinicPlatformSourceAdoptionDecision;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
  applicability: string;
  decisionNote: string | null;
  now?: Date;
}

export interface ClinicPlatformProductInstructionVersionListInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  referenceId?: string;
  now?: Date;
}

export type ClinicPlatformSourceAdoptionStoreFailure = {
  ok: false;
  code: string;
  message: string;
};

export type ClinicPlatformSourceAdoptionListResult =
  | {
      ok: true;
      adoptions: readonly PublicClinicPlatformSourceAdoption[];
    }
  | ClinicPlatformSourceAdoptionStoreFailure;

export type ClinicPlatformSourceAdoptionDecideResult =
  | {
      ok: true;
      replayed: boolean;
      decisionReceipt: ClinicPlatformSourceAdoptionDecisionReceipt;
      currentDecision: PublicClinicPlatformSourceAdoption;
    }
  | ClinicPlatformSourceAdoptionStoreFailure;

export type ClinicPlatformProductInstructionVersionListResult =
  | {
      ok: true;
      versions: readonly PublicPlatformProductInstructionVersion[];
    }
  | ClinicPlatformSourceAdoptionStoreFailure;

/**
 * Durable clinic adoption store. Production must use SQL;
 * in-memory is test/construction injection only.
 * C1: optional readonly instruction origin mapping port; C2: optional clinical
 * scope port. Postgres wires both on the same executor. Missing configuration →
 * route 503 (no production memory fallback).
 */
export interface ClinicPlatformSourceAdoptionStore {
  readonly instructionOriginMappings?: ClinicInstructionOriginMappingStore;
  readonly clinicalScopes?: ClinicProductInstructionClinicalScopeStore;
  listAdoptions(
    input: ClinicPlatformSourceAdoptionListInput,
  ): Promise<ClinicPlatformSourceAdoptionListResult>;
  decide(
    input: ClinicPlatformSourceAdoptionDecideInput,
  ): Promise<ClinicPlatformSourceAdoptionDecideResult>;
  listProductInstructionVersions(
    input: ClinicPlatformProductInstructionVersionListInput,
  ): Promise<ClinicPlatformProductInstructionVersionListResult>;
}
