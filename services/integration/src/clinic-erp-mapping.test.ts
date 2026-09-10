import { describe, expect, it } from "vitest";
import { parseEnvironment } from "./config.js";
import {
  lookupClinicErpMapping,
  resolveClinicErpMapping,
} from "./clinic-erp-mapping.js";

const erpCredentials = {
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "lab.localhost",
  ERPNEXT_API_KEY: "synthetic-key",
  ERPNEXT_API_SECRET: "synthetic-secret",
  ERPNEXT_COMPANY: "AI Clinic Synthetic",
  ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
  ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
  ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
};

const mappingEnv = {
  CLINIC_ERP_TENANT_ID: "tenant-lab",
  CLINIC_ERP_CLINIC_ID: "clinic-lab",
  ERPNEXT_WAREHOUSE: "Stores - ACS",
  ERPNEXT_CUSTOMER: "ACI0147-SYNTH-CUSTOMER",
  CLINIC_TIMEZONE: "Asia/Shanghai",
};

describe("clinic ERP mapping", () => {
  it("stays unconfigured when mapping variables are blank", () => {
    expect(
      resolveClinicErpMapping(
        parseEnvironment({
          ...erpCredentials,
          CLINIC_ERP_TENANT_ID: "",
          CLINIC_ERP_CLINIC_ID: "",
          ERPNEXT_WAREHOUSE: "",
          ERPNEXT_CUSTOMER: "",
          CLINIC_TIMEZONE: "",
        }),
      ),
    ).toBeUndefined();
  });

  it("rejects partial mapping variables", () => {
    expect(() =>
      parseEnvironment({
        ...erpCredentials,
        CLINIC_ERP_TENANT_ID: "tenant-lab",
        ERPNEXT_WAREHOUSE: "Stores - ACS",
      }),
    ).toThrow(/must be configured together/);
  });

  it("rejects an invalid IANA timezone", () => {
    expect(() =>
      parseEnvironment({
        ...erpCredentials,
        ...mappingEnv,
        CLINIC_TIMEZONE: "Shanghai",
      }),
    ).toThrow(/CLINIC_TIMEZONE/);
  });

  it("returns the mapping only for the exact tenant and clinic", () => {
    const mapping = resolveClinicErpMapping(
      parseEnvironment({ ...erpCredentials, ...mappingEnv }),
    );
    expect(mapping).toMatchObject({
      tenantId: "tenant-lab",
      clinicId: "clinic-lab",
      company: "AI Clinic Synthetic",
      warehouseCode: "Stores - ACS",
      customerCode: "ACI0147-SYNTH-CUSTOMER",
      timezone: "Asia/Shanghai",
    });
    expect(
      lookupClinicErpMapping(mapping, {
        tenantId: "tenant-lab",
        clinicId: "clinic-lab",
      }),
    ).toEqual({ status: "mapped", mapping });
    expect(
      lookupClinicErpMapping(mapping, {
        tenantId: "tenant-other",
        clinicId: "clinic-lab",
      }),
    ).toEqual({ status: "mismatch" });
    expect(
      lookupClinicErpMapping(undefined, {
        tenantId: "tenant-lab",
        clinicId: "clinic-lab",
      }),
    ).toEqual({ status: "unconfigured" });
  });
});
