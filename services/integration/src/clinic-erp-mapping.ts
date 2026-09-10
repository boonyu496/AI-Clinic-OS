import type { ResourceScope } from "./domain/authorization.js";
import type { Environment } from "./config.js";

export const clinicErpMappingVersion = "aci0165-clinic-erp-mapping-v1" as const;

export const CLINIC_ERP_MAPPING_KEYS = [
  "CLINIC_ERP_TENANT_ID",
  "CLINIC_ERP_CLINIC_ID",
  "ERPNEXT_WAREHOUSE",
  "ERPNEXT_CUSTOMER",
  "CLINIC_TIMEZONE",
] as const;

export interface ClinicErpMapping {
  tenantId: string;
  clinicId: string;
  company: string;
  warehouseCode: string;
  customerCode: string;
  timezone: string;
  mappingVersion: typeof clinicErpMappingVersion;
}

export type ClinicErpMappingLookup =
  | { status: "unconfigured" }
  | { status: "mismatch" }
  | { status: "mapped"; mapping: ClinicErpMapping };

type MappingEnvironment = Environment & {
  ERPNEXT_COMPANY: string;
  CLINIC_ERP_TENANT_ID: string;
  CLINIC_ERP_CLINIC_ID: string;
  ERPNEXT_WAREHOUSE: string;
  ERPNEXT_CUSTOMER: string;
  CLINIC_TIMEZONE: string;
};

function isMappingConfigured(
  environment: Environment,
): environment is MappingEnvironment {
  return Boolean(
    environment.ERPNEXT_COMPANY &&
    environment.CLINIC_ERP_TENANT_ID &&
    environment.CLINIC_ERP_CLINIC_ID &&
    environment.ERPNEXT_WAREHOUSE &&
    environment.ERPNEXT_CUSTOMER &&
    environment.CLINIC_TIMEZONE,
  );
}

export function resolveClinicErpMapping(
  environment: Environment,
): ClinicErpMapping | undefined {
  if (!isMappingConfigured(environment)) return undefined;
  return {
    tenantId: environment.CLINIC_ERP_TENANT_ID,
    clinicId: environment.CLINIC_ERP_CLINIC_ID,
    company: environment.ERPNEXT_COMPANY,
    warehouseCode: environment.ERPNEXT_WAREHOUSE,
    customerCode: environment.ERPNEXT_CUSTOMER,
    timezone: environment.CLINIC_TIMEZONE,
    mappingVersion: clinicErpMappingVersion,
  };
}

export function lookupClinicErpMapping(
  mapping: ClinicErpMapping | undefined,
  scope: ResourceScope,
): ClinicErpMappingLookup {
  if (!mapping) return { status: "unconfigured" };
  if (
    mapping.tenantId !== scope.tenantId ||
    mapping.clinicId !== scope.clinicId
  ) {
    return { status: "mismatch" };
  }
  return { status: "mapped", mapping };
}
