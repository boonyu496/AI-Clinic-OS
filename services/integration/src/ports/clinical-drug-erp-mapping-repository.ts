import type { ResourceScope } from "../domain/authorization.js";
import type {
  ClinicalDrugErpMappingRecord,
  ConfirmClinicalDrugErpMappingInput,
} from "../domain/clinical-drug-erp-mapping.js";

export type ClinicalDrugErpMappingAuditAction =
  | "CLINICAL_DRUG_ERP_MAPPING_WRITE"
  | "CLINICAL_DRUG_ERP_MAPPING_DEACTIVATE";

export interface ClinicalDrugErpMappingAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: ClinicalDrugErpMappingAuditAction;
  outcome: "ATTEMPTED" | "SUCCEEDED" | "FAILED";
  mappingId?: string;
  catalogItemId?: string;
  erpItemCode?: string;
  mappingVersion?: number;
  failureCode?: string;
}

export interface ConfirmClinicalDrugErpMappingCommand
  extends ConfirmClinicalDrugErpMappingInput {
  scope: ResourceScope;
  actorId: string;
  actorRole: string;
  correlationId: string;
  now: Date;
}

export interface DeactivateClinicalDrugErpMappingCommand {
  scope: ResourceScope;
  mappingId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  now: Date;
}

export interface ClinicalDrugErpMappingRepository {
  listForCatalogItem(
    scope: ResourceScope,
    catalogItemId: string,
  ): Promise<ClinicalDrugErpMappingRecord[]>;
  listForClinic(scope: ResourceScope): Promise<ClinicalDrugErpMappingRecord[]>;
  confirm(
    command: ConfirmClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord>;
  deactivate(
    command: DeactivateClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord>;
}
